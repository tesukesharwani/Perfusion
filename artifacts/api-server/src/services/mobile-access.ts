import type { RequestHandler } from "express";
import type { Pool } from "pg";
import type { SafeUser } from "@workspace/db";

type Database = Pick<Pool, "query">;

export async function ensureMobileAccessSchema(database: Database): Promise<void> {
  await database.query(`CREATE TABLE IF NOT EXISTS seeker_mobile_access (
    user_id varchar PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    first_observed_at timestamptz NOT NULL DEFAULT now()
  )`);
}

export async function recordMobileAccess(database: Database, userId: string): Promise<void> {
  await database.query(
    `INSERT INTO seeker_mobile_access (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
}

export async function withAdminMobileAccess<T extends { id: string; role?: string | null }>(
  database: Database, users: T[],
): Promise<(T & { firstMobileAccessAt: string | null })[]> {
  const ids = users.filter(user => user.role === "care_seeker").map(user => user.id);
  const rows = ids.length ? (await database.query(
    `SELECT user_id, first_observed_at FROM seeker_mobile_access WHERE user_id = ANY($1::varchar[])`,
    [ids],
  )).rows : [];
  const timestamps = new Map<string, string>(rows.map(row => [
    row.user_id, new Date(row.first_observed_at).toISOString(),
  ]));
  return users.map(user => ({
    ...user,
    firstMobileAccessAt: user.role === "care_seeker" ? timestamps.get(user.id) ?? null : null,
  }));
}

// Not isAuthenticated: verified/approved/profile-complete are intentionally NOT
// prerequisites for this evidence. Keep this guard local to the acknowledgment.
export function mobileAccessHandler(dependencies: {
  getUser: (id: string) => Promise<SafeUser | null>;
  record: (id: string) => Promise<void>;
}): RequestHandler {
  return async (req, res): Promise<void> => {
    res.set("Cache-Control", "no-store");
    try {
      const userId = req.session?.userId;
      if (!userId) {
        res.status(401).json({ message: "Unauthorized" }); return;
      }
      const user = await dependencies.getUser(userId);
      if (!user || !user.isActive) {
        res.status(401).json({ message: "Unauthorized" }); return;
      }
      const platform = req.get("X-Client-Type");
      if (user.role !== "care_seeker"
          || req.session.passwordRecoveryVerifiedAt !== undefined
          || req.get("X-Mobile-Client") !== "1"
          || (platform !== "ios" && platform !== "android")
          || req.session.clientType !== platform) {
        res.status(403).json({ message: "Native Seeker session required" }); return;
      }
      if (Object.keys(req.query).length || (req.body !== undefined &&
          (req.body === null || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length))) {
        res.status(400).json({ message: "No body or query parameters accepted" }); return;
      }
      await dependencies.record(user.id);
      res.status(204).end();
    } catch {
      // No account, request body, session, credentials or timestamp in logs.
      req.log?.warn("Mobile access acknowledgment unavailable");
      res.status(503).json({ message: "Mobile access acknowledgment unavailable" });
    }
  };
}
