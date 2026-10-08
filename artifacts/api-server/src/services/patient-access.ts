import type { PoolClient } from "pg";
import { getPool } from "../db";

export class PatientFoundationError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "PatientFoundationError";
  }
}

export type PatientSql = Pick<PoolClient, "query">;
export type PatientHospitalScope = Readonly<{ actorUserId: string; hospitalAccountId: string }>;
const issuedScopes = new WeakSet<PatientHospitalScope>();

type Account = {
  id: string;
  role: string | null;
  isActive: boolean | null;
  approvalStatus: string | null;
};

async function account(sql: PatientSql, id: string, lock: boolean): Promise<Account | undefined> {
  return (await sql.query<Account>(
    `SELECT id, role, is_active AS "isActive", approval_status AS "approvalStatus"
       FROM users WHERE id = $1${lock ? " FOR SHARE" : ""}`,
    [id],
  )).rows[0];
}

async function validateScope(scope: PatientHospitalScope, sql: PatientSql, lock: boolean): Promise<void> {
  const actor = await account(sql, scope.actorUserId, lock);
  if (!actor || actor.isActive !== true) {
    throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "Patient access denied.");
  }
  if (actor.role !== "admin" && (actor.role !== "care_seeker" ||
      actor.approvalStatus !== "approved" ||
      actor.id !== scope.hospitalAccountId)) {
    throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "Patient access denied.");
  }
  const hospital = actor.id === scope.hospitalAccountId ? actor : await account(sql, scope.hospitalAccountId, lock);
  if (!hospital || hospital.role !== "care_seeker" || hospital.isActive !== true ||
      hospital.approvalStatus !== "approved") {
    throw new PatientFoundationError(403, "HOSPITAL_ACCOUNT_INVALID", "An approved canonical Seeker Hospital account is required.");
  }
}

/** actorUserId must come from authenticated server identity, never request input.
 * A Seeker Hospital has one shared login: its own user ID is the patient owner.
 * Do not resolve separate staff accounts through an account-membership link.
 * Admin operations require an explicit hospital context; there is no global scope.
 */
export async function resolvePatientHospitalScope(actorUserId: string, hospitalAccountId?: string): Promise<PatientHospitalScope> {
  const actor = await account(getPool(), actorUserId, false);
  if (!actor || (actor.role === "admin" && !hospitalAccountId)) {
    throw new PatientFoundationError(403, "HOSPITAL_CONTEXT_REQUIRED", "An authorized hospital context is required.");
  }
  const canonicalId = actor.role === "admin" ? hospitalAccountId! : actor.id;
  if (hospitalAccountId && hospitalAccountId !== canonicalId) {
    throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "Patient access denied.");
  }
  const scope = Object.freeze({ actorUserId, hospitalAccountId: canonicalId });
  await validateScope(scope, getPool(), false);
  issuedScopes.add(scope);
  return scope;
}

/** Revalidate account authorization on every operation, including write transactions. */
export async function authorizePatientScope(scope: PatientHospitalScope, sql: PatientSql = getPool(), lock = false): Promise<void> {
  if (!issuedScopes.has(scope)) {
    throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "An authenticated hospital scope is required.");
  }
  await validateScope(scope, sql, lock);
}
