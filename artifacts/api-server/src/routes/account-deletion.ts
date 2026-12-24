import type { Express } from "express";
import { z } from "zod";
import { isAdmin, isAuthenticated } from "../auth";
import { getPool } from "../db";
import { logger } from "../lib/logger";
import { completeAccountDeletion, deletionCodeDigest, issueDeletionCode, sendDeletionEmail } from "../services/account-deletion";

const emailSchema = z.string().trim().email().max(320).transform(s => s.toLowerCase());
const limits = new Map<string, { count: number; until: number }>();
function allowRequest(ip: string) {
  const now = Date.now();
  for (const [key, item] of limits) if (item.until < now) limits.delete(key);
  const item = limits.get(ip) || { count: 0, until: now + 15 * 60_000 };
  limits.set(ip, item);
  return ++item.count <= 15;
}

export function registerAccountDeletionRoutes(app: Express) {
  app.post("/api/account-deletion/request-code", async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    if (!allowRequest(req.ip || "unknown")) {
      res.status(429).json({ message: "Please wait before trying again." });
      return;
    }
    const input = emailSchema.safeParse(req.body?.email);
    if (!input.success) {
      res.status(400).json({ message: "Enter a valid email address." });
      return;
    }
    try {
      const { rows: [user] } = await getPool().query(`
        SELECT id,email FROM users WHERE lower(email)=$1 AND role IN ('care_seeker','provider')
        AND NOT EXISTS (SELECT 1 FROM account_deletion_requests r WHERE r.user_id=users.id AND r.status='completed')
      `, [input.data]);
      if (user) await issueDeletionCode(user.id, user.email);
      // Identical response for unknown/closed accounts; never expose account existence.
      res.json({ message: "If an eligible account exists, a verification code will be sent to its email address." });
    } catch {
      logger.error("account_deletion_code_delivery_failed");
      // Delivery problems must not disclose whether this email has an account.
      res.json({ message: "If an eligible account exists, a verification code will be sent to its email address." });
    }
  });

  app.post("/api/account-deletion", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!allowRequest(req.ip || "unknown")) return res.status(429).json({ message: "Please wait before trying again." });
    const input = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/), confirmed: z.literal(true) }).safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: "Enter the verification code and confirm your request." });
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const { rows: [user] } = await client.query(`
        SELECT id FROM users WHERE lower(email)=$1 AND role IN ('care_seeker','provider')
        AND NOT EXISTS (SELECT 1 FROM account_deletion_requests r WHERE r.user_id=users.id AND r.status='completed')
      `, [input.data.email]);
      if (!user) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "The code is invalid or expired." });
      }
      // UPDATE locks the challenge and atomically consumes an attempt across sessions.
      const { rows: [challenge] } = await client.query(`
        UPDATE account_deletion_challenges SET attempts=attempts+1
        WHERE user_id=$1 AND attempts<5 AND expires_at>now() RETURNING digest
      `, [user.id]);
      if (!challenge || challenge.digest !== deletionCodeDigest(user.id, input.data.code)) {
        await client.query("COMMIT");
        return res.status(400).json({ message: "The code is invalid or expired." });
      }
      const { rows: [request] } = await client.query(`
        INSERT INTO account_deletion_requests(user_id) VALUES ($1)
        ON CONFLICT(user_id) DO UPDATE SET user_id=EXCLUDED.user_id
        RETURNING id,status,requested_at AS "requestedAt"
      `, [user.id]);
      await client.query("DELETE FROM account_deletion_challenges WHERE user_id=$1", [user.id]);
      await client.query("COMMIT");

      const reviewDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const retentionBasis =
        "Self-service verified account deletion: eligible login credentials, contact details, and Apple tokens were cleared automatically; clinical Case Files, clinician identity, and statutory audit/financial records remain retained under healthcare regulations.";
      try {
        const result = await completeAccountDeletion(request.id, user.id, retentionBasis, reviewDate);
        if (result.email) {
          void sendDeletionEmail(result.email)
            .then(() => getPool().query("UPDATE account_deletion_requests SET notification_email=NULL,notice_sent_at=now() WHERE id=$1", [result.requestId]))
            .catch(() => logger.error("account_deletion_completion_notice_failed"));
        }
        return res.json({
          id: request.id,
          status: "completed",
          requestedAt: request.requestedAt,
          completedAt: new Date().toISOString(),
        });
      } catch (completeErr) {
        const reason = completeErr instanceof Error ? completeErr.message : "";
        if (reason === "OUTSTANDING_CONSULTATIONS") {
          await getPool().query("DELETE FROM account_deletion_requests WHERE id=$1 AND status='pending'", [request.id]);
          return res.status(409).json({
            message: "Complete or cancel active consultations and live calls before deleting your account.",
          });
        }
        throw completeErr;
      }
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      logger.error("account_deletion_request_failed");
      return res.status(500).json({ message: "Could not complete the deletion request." });
    } finally { client.release(); }
  });

  app.get("/api/account-deletion", isAuthenticated, async (req: any, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const { rows } = await getPool().query(`
        SELECT id,status,requested_at AS "requestedAt",completed_at AS "completedAt"
        FROM account_deletion_requests WHERE user_id=$1
      `, [req.user.id]);
      res.json({ request: rows[0] || null });
    } catch {
      res.status(503).json({ message: "Could not load the deletion request." });
    }
  });

  app.get("/api/admin/account-deletion", isAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const { rows } = await getPool().query(`
        SELECT r.id,r.user_id AS "userId",concat_ws(' ',u.first_name,u.last_name) AS name,
        u.role,u.hospital_name AS "hospitalName",r.status,r.requested_at AS "requestedAt",
        r.completed_at AS "completedAt",r.retention_basis AS "retentionBasis",
        r.retention_review_date AS "retentionReviewDate",
        (r.notice_sent_at IS NOT NULL) AS "noticeSent"
        FROM account_deletion_requests r JOIN users u ON u.id=r.user_id
        ORDER BY r.requested_at DESC LIMIT 200
      `);
      res.json({ requests: rows });
    } catch {
      res.status(503).json({ message: "Could not load deletion requests." });
    }
  });

  app.post("/api/admin/account-deletion/:id/complete", isAdmin, async (req: any, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    const input = z.object({
      confirm: z.literal(true), processorsConfirmed: z.literal(true),
      retentionBasis: z.string().trim().min(20).max(2000),
      retentionReviewDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
        const date = new Date(`${s}T00:00:00Z`);
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s && date > new Date();
      }),
    }).safeParse(req.body);
    if (!z.string().uuid().safeParse(req.params.id).success || !input.success) {
      res.status(400).json({ message: "Confirm processor cleanup and provide the retention basis and a valid future review date." });
      return;
    }
    try {
      const result = await completeAccountDeletion(req.params.id, req.user.id, input.data.retentionBasis, input.data.retentionReviewDate);
      let noticeSent = !result.email && result.alreadyCompleted;
      if (result.email) {
        try {
          await sendDeletionEmail(result.email);
          await getPool().query("UPDATE account_deletion_requests SET notification_email=NULL,notice_sent_at=now() WHERE id=$1", [result.requestId]);
          noticeSent = true;
        }
        catch { logger.error("account_deletion_completion_notice_failed"); }
      }
      res.json({ status: "completed", noticeSent });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason === "OUTSTANDING_CONSULTATIONS") { res.status(409).json({ message: "Resolve active or future consultations before closing this account. No consultation has been changed." }); return; }
      if (reason === "REQUEST_NOT_FOUND") { res.status(404).json({ message: "Deletion request not found." }); return; }
      if (reason === "ACCOUNT_NOT_ELIGIBLE") { res.status(409).json({ message: "This account cannot be closed through this request." }); return; }
      logger.error("account_deletion_completion_failed");
      res.status(503).json({ message: "Account closure could not complete. No partial database changes were saved." });
    }
  });
}
