import { z } from "zod";
import { getPool } from "../db";
import { authorizePatientScope, PatientFoundationError, type PatientHospitalScope } from "./patient-access";
import { requireActiveRegistry } from "./patient-registry";
import type { PatientDetails } from "./patients";

const cursorSchema = z.object({ at: z.string().datetime(), id: z.string().min(1).max(64) });
function decodeCursor(value?: string): { at: string; id: string } | null {
  if (!value) return null;
  try {
    if (value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  } catch {
    throw new PatientFoundationError(400, "PATIENT_CURSOR_INVALID", "Invalid page cursor. Reload the list.");
  }
}
// Preserve PostgreSQL microseconds in cursors rather than rounding through a JavaScript Date.
const cursorTime = (alias: string) => `to_char(${alias}.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
function page<T extends { id: string; cursorAt: string }>(rows: T[]) {
  const items = rows.slice(0, 30);
  const last = items.at(-1);
  return {
    items: items.map(({ cursorAt: _cursorAt, ...row }) => row),
    nextCursor: rows.length > 30 && last
      ? Buffer.from(JSON.stringify({ at: last.cursorAt, id: last.id })).toString("base64url") : null,
  };
}

export async function listPatientDirectory(scope: PatientHospitalScope, query = "", rawCursor?: string) {
  const cursor = decodeCursor(rawCursor);
  if (cursor && !z.string().uuid().safeParse(cursor.id).success) {
    throw new PatientFoundationError(400, "PATIENT_CURSOR_INVALID", "Invalid page cursor. Reload the list.");
  }
  if (query.length > 255) throw new PatientFoundationError(400, "PATIENT_SEARCH_INVALID", "Search text is too long.");
  const pattern = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
  const digits = query.replace(/\D/g, "");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await authorizePatientScope(scope, client, true);
    await requireActiveRegistry(scope, client);
    const rows = (await client.query<PatientDetails & { cursorAt: string }>(`
      SELECT p.id, p.hospital_account_id AS "hospitalAccountId",
        p.perfusion_patient_id AS "perfusionPatientId", p.full_name AS "fullName", p.age, p.sex,
        p.created_at AS "createdAt", ${cursorTime("p")} AS "cursorAt",
        ARRAY(SELECT n.phone_number FROM patient_phone_numbers n WHERE n.patient_id = p.id
          ORDER BY n.created_at, n.id) AS "mobileNumbers"
      FROM patients p WHERE p.hospital_account_id = $1
        AND (p.full_name ILIKE $2 OR p.perfusion_patient_id ILIKE $2 OR
          ($3::text IS NOT NULL AND EXISTS(SELECT 1 FROM patient_phone_numbers n
            WHERE n.patient_id = p.id AND n.phone_number LIKE $3)))
        AND ($4::timestamptz IS NULL OR (p.created_at, p.id) < ($4::timestamptz, $5::uuid))
      ORDER BY p.created_at DESC, p.id DESC LIMIT 31`,
    [scope.hospitalAccountId, pattern, digits.length >= 3 ? `%${digits}%` : null, cursor?.at ?? null, cursor?.id ?? null])).rows;
    const result = page(rows);
    await client.query("COMMIT");
    return { patients: result.items, nextCursor: result.nextCursor };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function listPatientConsultations(scope: PatientHospitalScope, patientId: string, rawCursor?: string) {
  const cursor = decodeCursor(rawCursor);
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await authorizePatientScope(scope, client, true);
    await requireActiveRegistry(scope, client);
    const patient = (await client.query("SELECT id FROM patients WHERE id = $1 AND hospital_account_id = $2",
      [patientId, scope.hospitalAccountId])).rows[0];
    if (!patient) throw new PatientFoundationError(404, "PATIENT_NOT_FOUND", "Patient not found.");
    const rows = (await client.query<{
      id: string; serviceName: string; providerName: string | null; appointmentSlot: string | null;
      status: string; category: "first" | "follow_up" | null; amount: string; createdAt: Date | null; cursorAt: string;
    }>(`SELECT b.id, b.service_name AS "serviceName", b.provider_name AS "providerName",
        b.appointment_slot AS "appointmentSlot", b.status,
        b.consultation_category AS category, b.amount, b.created_at AS "createdAt",
        to_char(COALESCE(b.created_at, TIMESTAMP '1970-01-01'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"
      FROM bookings b WHERE b.patient_id = $1 AND b.user_id = $2 AND b.booking_type = 'consultation'
        AND ($3::timestamptz IS NULL OR (COALESCE(b.created_at, TIMESTAMP '1970-01-01'), b.id) <
          ($3::timestamptz AT TIME ZONE 'UTC', $4::varchar))
      ORDER BY COALESCE(b.created_at, TIMESTAMP '1970-01-01') DESC, b.id DESC LIMIT 31`,
    [patientId, scope.hospitalAccountId, cursor?.at ?? null, cursor?.id ?? null])).rows;
    const result = page(rows);
    await client.query("COMMIT");
    return { consultations: result.items, nextCursor: result.nextCursor };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
