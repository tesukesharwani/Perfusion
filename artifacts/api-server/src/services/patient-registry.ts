import { getPool } from "../db";
import { PatientFoundationError, authorizePatientScope, type PatientHospitalScope, type PatientSql } from "./patient-access";

export type RegistryContext = { enabled: boolean; ready: boolean; protocolVersion: 2; hospitalCity: string | null };
type Hospital = {
  id: string; role: string | null; isActive: boolean | null; approvalStatus: string | null;
  hospitalName: string | null; hospitalCity: string | null; prefix: string | null;
};
const hospitalColumns = `id, role, is_active AS "isActive", approval_status AS "approvalStatus",
  hospital_name AS "hospitalName", hospital_city AS "hospitalCity", patient_id_prefix AS prefix`;
const prefixable = (value: string | null) => (value || "").normalize("NFKD").replace(/[^a-zA-Z]/g, "").length >= 3;
function context(h: Hospital): RegistryContext {
  const hospitalCity = h.hospitalCity?.trim() || null;
  return {
    // Universally available to Care Seeker hospitals, not an account-by-account opt-in.
    // Approval, identity configuration and hospital data isolation remain enforced.
    enabled: true, protocolVersion: 2, hospitalCity,
    ready: h.isActive === true && h.approvalStatus === "approved" &&
      (!!h.prefix || (prefixable(h.hospitalName) && prefixable(hospitalCity))),
  };
}

/** Configuration/status only, not patient-data access. Shared login owns the hospital. */
export async function registryContextForActor(actorUserId: string, requestedHospitalId?: string, sql: PatientSql = getPool()): Promise<RegistryContext> {
  const actor = (await sql.query<{ role: string | null; isActive: boolean | null }>(
    `SELECT role, is_active AS "isActive" FROM users WHERE id = $1`, [actorUserId],
  )).rows[0];
  if (!actor || actor.isActive !== true) throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "Account access denied.");
  const hospitalId = actor.role === "admin" ? requestedHospitalId : actorUserId;
  if (!hospitalId || (actor.role !== "admin" && requestedHospitalId && requestedHospitalId !== actorUserId)) {
    throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "An authorized hospital context is required.");
  }
  if (actor.role !== "admin" && actor.role !== "care_seeker") {
    return { enabled: false, ready: false, protocolVersion: 2, hospitalCity: null };
  }
  const hospital = (await sql.query<Hospital>(`SELECT ${hospitalColumns} FROM users WHERE id = $1`, [hospitalId])).rows[0];
  if (!hospital || hospital.role !== "care_seeker") {
    throw new PatientFoundationError(403, "HOSPITAL_ACCOUNT_INVALID", "Select a Care Seeker Hospital account.");
  }
  return context(hospital);
}

export async function requireActiveRegistry(scope: PatientHospitalScope, sql: PatientSql = getPool()): Promise<void> {
  await authorizePatientScope(scope, sql);
  const status = await registryContextForActor(scope.actorUserId, scope.hospitalAccountId, sql);
  if (!status.enabled) throw new PatientFoundationError(403, "PATIENT_REGISTRY_INACTIVE", "The patient workflow is not activated for this hospital.");
  if (!status.ready) throw new PatientFoundationError(409, "PATIENT_REGISTRY_NOT_READY", "Add the hospital City in Profile and ensure the account is approved before booking.");
}

/** Admin city editing preserves all existing permanent Patient IDs. */
export async function setVerifiedHospitalCity(actorUserId: string, hospitalId: string, city: string): Promise<RegistryContext> {
  const value = city.trim();
  if (!value || value.length > 255 || !prefixable(value)) {
    throw new PatientFoundationError(400, "PATIENT_CITY_INVALID", "Enter the verified city with at least three Latin letters.");
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const actor = (await client.query(
      "SELECT id FROM users WHERE id = $1 AND role = 'admin' AND is_active = true FOR SHARE", [actorUserId],
    )).rows[0];
    if (!actor) throw new PatientFoundationError(403, "ADMIN_REQUIRED", "Admin access required.");
    const hospital = (await client.query<Hospital>(`SELECT ${hospitalColumns} FROM users WHERE id = $1 FOR UPDATE`, [hospitalId])).rows[0];
    if (!hospital || hospital.role !== "care_seeker") throw new PatientFoundationError(400, "HOSPITAL_ACCOUNT_INVALID", "Select a Care Seeker Hospital account.");
    await client.query("UPDATE users SET hospital_city = $1 WHERE id = $2", [value, hospitalId]);
    await client.query(
      `INSERT INTO audit_log (user_id, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5)`,
      [actorUserId, "patient_city_configured", "user", hospitalId, JSON.stringify({ previousCity: hospital.hospitalCity, hospitalCity: value, frozenPrefixPreserved: true })],
    );
    await client.query("COMMIT");
    return context({ ...hospital, hospitalCity: value });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
