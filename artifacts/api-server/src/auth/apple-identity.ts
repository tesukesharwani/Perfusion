import type { Pool } from "pg";
import type { JWTPayload } from "jose";
import { z } from "zod/v4";

export class AppleAccountError extends Error {
  constructor(public readonly reason: "existing_account" | "email_required" | "unavailable") {
    super(reason);
  }
}
const verifiedEmail = (claims: JWTPayload) => typeof claims.email === "string" &&
  (claims.email_verified === true || claims.email_verified === "true") &&
  z.email().max(254).safeParse(claims.email).success ? claims.email.toLowerCase() : null;

// Returning accounts are matched ONLY by the server-verified Apple subject.
// On creation, both unique constraints arbitrate concurrent requests.
export async function resolveAppleAccount(database: Pick<Pool, "query">, claims: JWTPayload,
  name: { firstName?: string; lastName?: string }, role?: "provider" | "care_seeker"): Promise<string> {
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255) throw new AppleAccountError("unavailable");
  const find = async () => (await database.query(
    `SELECT id, is_active FROM users WHERE apple_subject = $1 LIMIT 1`, [claims.sub],
  )).rows[0];
  const existing = await find();
  if (existing) {
    if (!existing.is_active) throw new AppleAccountError("unavailable");
    return existing.id;
  }
  const email = verifiedEmail(claims);
  if (!email) throw new AppleAccountError("email_required");
  const collision = (await database.query(
    `SELECT 1 FROM users WHERE lower(email) = $1 LIMIT 1`, [email],
  )).rows[0];
  if (collision) {
    // A concurrent transaction may just have created this same Apple identity.
    const concurrent = await find();
    if (concurrent?.is_active) return concurrent.id;
    throw new AppleAccountError("existing_account");
  }
  const firstName = name.firstName?.trim().slice(0, 100) || null;
  const lastName = name.lastName?.trim().slice(0, 100) || null;
  // The sub was verified upstream; email is never accepted from a client profile.
  const inserted = (await database.query(
    `INSERT INTO users (email, apple_subject, first_name, last_name, role, email_verified, approval_status)
     VALUES ($1,$2,$3,$4,$5,true,'pending')
     ON CONFLICT DO NOTHING RETURNING id`,
    [email, claims.sub, firstName, lastName, role ?? "care_seeker"],
  )).rows[0];
  if (inserted) return inserted.id;
  const concurrent = await find();
  if (concurrent) {
    if (!concurrent.is_active) throw new AppleAccountError("unavailable");
    return concurrent.id;
  }
  throw new AppleAccountError("existing_account");
}
