import type { Request, RequestHandler } from "express";
import type { Pool } from "pg";
import type { SafeUser } from "@workspace/db";

type Database = Pick<Pool, "query">;
export type AccessSource = "android" | "ios" | "web";
const supportedRoles = new Set(["care_seeker", "provider", "admin"]);

export async function ensureMobileAccessSchema(database: Database): Promise<void> {
  await database.query(`CREATE TABLE IF NOT EXISTS seeker_mobile_access (
    user_id varchar PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    first_observed_at timestamptz NOT NULL DEFAULT now()
  )`);
  await database.query(`CREATE TABLE IF NOT EXISTS account_access (
    user_id varchar PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    first_android_at timestamptz,
    first_ios_at timestamptz,
    latest_at timestamptz NOT NULL,
    latest_source varchar(7) NOT NULL CHECK (latest_source IN ('android', 'ios', 'web'))
  )`);
}

/** One atomic statement: delayed/concurrent writes cannot split or regress latest. */
export async function recordAccountAccess(database: Database, userId: string, source: AccessSource): Promise<void> {
  if (!["android", "ios", "web"].includes(source)) throw new Error("Unsupported access source");
  await database.query(
    `INSERT INTO account_access AS stored (user_id, first_android_at, first_ios_at, latest_at, latest_source)
     SELECT $1, CASE WHEN $2 = 'android' THEN statement_timestamp() END,
       CASE WHEN $2 = 'ios' THEN statement_timestamp() END, statement_timestamp(), $2
     ON CONFLICT (user_id) DO UPDATE SET
       first_android_at = LEAST(stored.first_android_at, EXCLUDED.first_android_at),
       first_ios_at = LEAST(stored.first_ios_at, EXCLUDED.first_ios_at),
       latest_at = GREATEST(stored.latest_at, EXCLUDED.latest_at),
       latest_source = CASE WHEN EXCLUDED.latest_at > stored.latest_at
         THEN EXCLUDED.latest_source ELSE stored.latest_source END`,
    [userId, source],
  );
}

export const recordMobileAccess = recordAccountAccess;

/** Called only from successful Web auth/account responses; failures never escape. */
export async function recordConfirmedWebAccess(
  database: Database,
  req: Pick<Request, "session" | "get" | "log">,
  account: SafeUser | (() => Promise<SafeUser | null>),
): Promise<void> {
  const userId = req.session?.userId;
  if (!userId || req.session.clientType !== "web"
      || req.session.passwordRecoveryVerifiedAt !== undefined
      || req.session.mobileGoogleOAuthState !== undefined
      || req.get("X-Mobile-Client") === "1"
      || (req.get("X-Client-Type") !== undefined && req.get("X-Client-Type") !== "web")) return;
  try {
    const user = typeof account === "function" ? await account() : account;
    if (user?.id === userId && user.isActive && supportedRoles.has(user.role ?? "")) {
      await recordAccountAccess(database, userId, "web");
    }
  } catch {
    req.log?.warn("Account access tracking unavailable");
  }
}

const iso = (value: Date | string | null | undefined): string | null =>
  value == null ? null : new Date(value).toISOString();

export async function withAdminMobileAccess<T extends { id: string; role?: string | null }>(
  database: Database, users: T[],
){
  const ids = users.map(user => user.id);
  const rows = ids.length ? (await database.query(
    `SELECT ids.user_id, legacy.first_observed_at, access.first_android_at,
       access.first_ios_at, access.latest_at, access.latest_source
     FROM unnest($1::varchar[]) AS ids(user_id)
     LEFT JOIN seeker_mobile_access legacy ON legacy.user_id = ids.user_id
     LEFT JOIN account_access access ON access.user_id = ids.user_id`,
    [ids],
  )).rows : [];
  const records = new Map(rows.map(row => [row.user_id, row]));
  return users.map(user => {
    const row = records.get(user.id);
    const legacyMobileAccessAt = iso(row?.first_observed_at);
    const firstAndroidAccessAt = iso(row?.first_android_at);
    const firstIosAccessAt = iso(row?.first_ios_at);
    const firsts = [legacyMobileAccessAt, firstAndroidAccessAt, firstIosAccessAt]
      .filter((value): value is string => value !== null).sort();
    return {
      ...user,
      firstMobileAccessAt: firsts[0] ?? null,
      legacyMobileAccessAt, firstAndroidAccessAt, firstIosAccessAt,
      latestAccessAt: iso(row?.latest_at),
      latestAccessSource: (row?.latest_source ?? null) as AccessSource | null,
    };
  });
}

// Not isAuthenticated: verified/approved/profile-complete are intentionally NOT
// prerequisites for this evidence. Keep this guard local to the acknowledgment.
export function mobileAccessHandler(dependencies: {
  getUser: (id: string) => Promise<SafeUser | null>;
  record: (id: string, platform: "android" | "ios") => Promise<void>;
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
      if (!supportedRoles.has(user.role ?? "")
          || req.session.passwordRecoveryVerifiedAt !== undefined
          || req.get("X-Mobile-Client") !== "1"
          || (platform !== "ios" && platform !== "android")
          || req.session.clientType !== platform) {
        res.status(403).json({ message: "Native account session required" }); return;
      }
      if (Object.keys(req.query).length || (req.body !== undefined &&
          (req.body === null || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length))) {
        res.status(400).json({ message: "No body or query parameters accepted" }); return;
      }
      await dependencies.record(user.id, platform);
      res.status(204).end();
    } catch {
      // No account, request body, session, credentials or timestamp in logs.
      req.log?.warn("Mobile access acknowledgment unavailable");
      res.status(503).json({ message: "Mobile access acknowledgment unavailable" });
    }
  };
}
