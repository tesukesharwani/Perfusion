import type { PoolClient } from "pg";
import { z } from "zod/v4";
import { getPool } from "../db";
import { authorizePatientScope, PatientFoundationError, type PatientHospitalScope } from "./patient-access";
import { consumePatientIdentity, reservePatientIdentity, type ReservedPatientIdentity } from "./patient-id";

const draftSchema = z.object({
  fullName: z.string().trim().min(1).max(255),
  age: z.number().int().min(0).max(2147483647),
  sex: z.enum(["male", "female", "other"]),
  mobileNumbers: z.array(z.string()).max(40).default([]),
}).strict();
export type PatientDraft = z.input<typeof draftSchema>;
export function validatePatientDraft(draft: unknown): PatientDraft {
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success) throw new PatientFoundationError(400, "PATIENT_DETAILS_INVALID", "Provide a patient name, recorded age, sex and valid mobile numbers.");
  phoneNumbers(parsed.data.mobileNumbers);
  return parsed.data;
}
export type PatientRecord = {
  id: string; hospitalAccountId: string; perfusionPatientId: string;
  fullName: string; age: number; sex: "male" | "female" | "other"; createdAt: Date;
};
export type PatientDetails = PatientRecord & { mobileNumbers: string[] };
const patientColumns = `id, hospital_account_id AS "hospitalAccountId", perfusion_patient_id AS "perfusionPatientId",
  full_name AS "fullName", age, sex, created_at AS "createdAt"`;

function phoneNumbers(values: string[]): string[] {
  return [...new Set(values.map((value) => {
    const phone = value.trim().replace(/[\s().-]/g, "");
    if (!/^\+[1-9][0-9]{6,14}$/.test(phone)) {
      throw new PatientFoundationError(400, "PATIENT_PHONE_INVALID", "Enter a mobile number with its country code.");
    }
    return phone;
  }))];
}

function patientKey(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new PatientFoundationError(400, "PATIENT_KEY_INVALID", "Invalid patient key.");
  }
}

async function insertPhones(client: PoolClient, scope: PatientHospitalScope, patientId: string, phones: string[]): Promise<void> {
  for (const phone of phones) {
    await client.query(
      `INSERT INTO patient_phone_numbers (patient_id, phone_number, added_by_user_id)
       VALUES ($1, $2, $3) ON CONFLICT (patient_id, phone_number) DO NOTHING`,
      [patientId, phone, scope.actorUserId],
    );
  }
}

/** Internal only: no standalone creation, activation, demographic edit or delete API.
 * Later booking integration can supply a transaction and a pre-reserved identity
 * so patient + booking + clinical records commit atomically.
 */
export async function createPatient(
  scope: PatientHospitalScope, draft: PatientDraft,
  transaction?: { client: PoolClient; identity: ReservedPatientIdentity },
): Promise<PatientDetails> {
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success) throw new PatientFoundationError(400, "PATIENT_DETAILS_INVALID", "Provide a patient name, recorded age, sex and valid mobile numbers.");
  const phones = phoneNumbers(parsed.data.mobileNumbers);
  await authorizePatientScope(scope, transaction?.client || getPool());
  const identity = transaction?.identity || await reservePatientIdentity(scope);
  const client = transaction?.client || await getPool().connect();
  const ownsTransaction = !transaction;
  try {
    if (ownsTransaction) await client.query("BEGIN");
    await authorizePatientScope(scope, client, true);
    consumePatientIdentity(scope, identity);
    const patient = (await client.query<PatientRecord>(
      `INSERT INTO patients (id, hospital_account_id, perfusion_patient_id, full_name, age, sex, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${patientColumns}`,
      [identity.id, scope.hospitalAccountId, identity.perfusionPatientId, parsed.data.fullName, parsed.data.age, parsed.data.sex, scope.actorUserId],
    )).rows[0]!;
    await insertPhones(client, scope, patient.id, phones);
    if (ownsTransaction) await client.query("COMMIT");
    return { ...patient, mobileNumbers: phones };
  } catch (error) {
    if (ownsTransaction) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (ownsTransaction) client.release();
  }
}

export async function getPatient(scope: PatientHospitalScope, patientId: string): Promise<PatientDetails> {
  patientKey(patientId);
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await authorizePatientScope(scope, client, true);
    const patient = (await client.query<PatientRecord>(
      `SELECT ${patientColumns} FROM patients WHERE id = $1 AND hospital_account_id = $2`,
      [patientId, scope.hospitalAccountId],
    )).rows[0];
    if (!patient) throw new PatientFoundationError(404, "PATIENT_NOT_FOUND", "Patient not found.");
    const phones = (await client.query<{ phoneNumber: string }>(
      "SELECT phone_number AS \"phoneNumber\" FROM patient_phone_numbers WHERE patient_id = $1 ORDER BY created_at, id", [patient.id],
    )).rows.map((row) => row.phoneNumber);
    await client.query("COMMIT");
    return { ...patient, mobileNumbers: phones };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function addPatientPhoneNumbers(scope: PatientHospitalScope, patientId: string, values: string[], transactionClient?: PoolClient): Promise<void> {
  patientKey(patientId);
  const phones = phoneNumbers(values);
  const client = transactionClient || await getPool().connect();
  try {
    if (!transactionClient) await client.query("BEGIN");
    await authorizePatientScope(scope, client, true);
    const patient = (await client.query(
      "SELECT id FROM patients WHERE id = $1 AND hospital_account_id = $2 FOR SHARE", [patientId, scope.hospitalAccountId],
    )).rows[0];
    if (!patient) throw new PatientFoundationError(404, "PATIENT_NOT_FOUND", "Patient not found.");
    await insertPhones(client, scope, patientId, phones);
    if (!transactionClient) await client.query("COMMIT");
  } catch (error) {
    if (!transactionClient) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (!transactionClient) client.release();
  }
}

export async function searchPatients(scope: PatientHospitalScope, query: string): Promise<PatientDetails[]> {
  if (query.length > 255) throw new PatientFoundationError(400, "PATIENT_SEARCH_INVALID", "Search text is too long.");
  const pattern = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
  const digits = query.replace(/\D/g, "");
  const phonePattern = digits.length >= 3 ? `%${digits}%` : null;
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await authorizePatientScope(scope, client, true);
    const rows = (await client.query<PatientDetails>(
      `SELECT ${patientColumns}, ARRAY(
         SELECT n.phone_number FROM patient_phone_numbers n WHERE n.patient_id = p.id ORDER BY n.created_at, n.id
       ) AS "mobileNumbers"
       FROM patients p WHERE p.hospital_account_id = $1 AND
         (p.full_name ILIKE $2 OR p.perfusion_patient_id ILIKE $2 OR
          ($3::text IS NOT NULL AND EXISTS (
            SELECT 1 FROM patient_phone_numbers n WHERE n.patient_id = p.id AND n.phone_number LIKE $3
          )))
       ORDER BY p.created_at DESC, p.id LIMIT 20`,
      [scope.hospitalAccountId, pattern, phonePattern],
    )).rows;
    await client.query("COMMIT");
    return rows;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
