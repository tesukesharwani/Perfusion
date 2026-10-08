import { randomUUID } from "node:crypto";
import { getPool } from "../db";
import { authorizePatientScope, PatientFoundationError, type PatientHospitalScope } from "./patient-access";

export type ReservedPatientIdentity = Readonly<{
  id: string;
  hospitalAccountId: string;
  perfusionPatientId: string;
}>;
const reservations = new WeakSet<ReservedPatientIdentity>();

function prefixLetters(value: string | null, label: string): string {
  const letters = (value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z]/g, "").toUpperCase();
  if (letters.length < 3) {
    throw new PatientFoundationError(409, "PATIENT_PREFIX_CONFIGURATION_REQUIRED", `Configure a verified ${label} with at least three Latin letters before creating patients.`);
  }
  return letters.slice(0, 3);
}

/** Must run BEFORE any caller-owned booking transaction/row locks.
 * This separate committed reservation intentionally consumes numbers on failure.
 * Never call from startup or a legacy booking path.
 */
export async function reservePatientIdentity(scope: PatientHospitalScope): Promise<ReservedPatientIdentity> {
  await authorizePatientScope(scope);
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    // Take the exclusive hospital lock before shared membership locks, avoiding
    // shared-to-exclusive upgrades when concurrent requests freeze a prefix.
    const hospital = (await client.query<{ hospitalName: string | null; hospitalCity: string | null; prefix: string | null }>(
      `SELECT hospital_name AS "hospitalName", hospital_city AS "hospitalCity", patient_id_prefix AS prefix
       FROM users WHERE id = $1 FOR UPDATE`, [scope.hospitalAccountId],
    )).rows[0];
    await authorizePatientScope(scope, client, true);
    if (!hospital) throw new PatientFoundationError(403, "HOSPITAL_ACCOUNT_INVALID", "Hospital account not found.");
    const prefix = hospital.prefix || prefixLetters(hospital.hospitalName, "hospital name") + prefixLetters(hospital.hospitalCity, "city");
    if (!/^[A-Z]{6}$/.test(prefix)) {
      throw new PatientFoundationError(409, "PATIENT_PREFIX_INVALID", "The hospital patient-ID prefix is invalid.");
    }
    if (!hospital.prefix) {
      await client.query("UPDATE users SET patient_id_prefix = $1 WHERE id = $2 AND patient_id_prefix IS NULL", [prefix, scope.hospitalAccountId]);
    }
    await client.query("INSERT INTO patient_id_sequences (prefix) VALUES ($1) ON CONFLICT (prefix) DO NOTHING", [prefix]);
    const allocated = (await client.query<{ value: number }>(
      `UPDATE patient_id_sequences SET last_value = last_value + 1, updated_at = now()
       WHERE prefix = $1 AND last_value < 99999 RETURNING last_value AS value`, [prefix],
    )).rows[0];
    if (!allocated) throw new PatientFoundationError(409, "PATIENT_ID_EXHAUSTED", "The five-digit patient-ID sequence is exhausted. Contact Admin.");
    await client.query("COMMIT");
    const identity = Object.freeze({
      id: randomUUID(), hospitalAccountId: scope.hospitalAccountId,
      perfusionPatientId: prefix + String(allocated.value).padStart(5, "0"),
    });
    reservations.add(identity);
    return identity;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function consumePatientIdentity(scope: PatientHospitalScope, identity: ReservedPatientIdentity): void {
  if (!reservations.has(identity) || identity.hospitalAccountId !== scope.hospitalAccountId) {
    throw new PatientFoundationError(403, "PATIENT_ID_RESERVATION_INVALID", "A server-reserved identity for this hospital is required.");
  }
  reservations.delete(identity);
}
