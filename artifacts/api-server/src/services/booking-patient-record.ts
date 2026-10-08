import { z } from "zod";
import type { Pool } from "pg";
import type { Booking, Provider } from "@workspace/db";
import { getPool } from "../db";
import { PatientFoundationError } from "./patient-access";
import { resolveConsultationLifecycle } from "./consultation-lifecycle";

const cursorSchema = z.object({ at: z.string().datetime({ precision: null }), id: z.string().min(1).max(64) });
function decodeCursor(raw?: string) {
  if (!raw) return null;
  try {
    if (raw.length > 512 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw new Error();
    return cursorSchema.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
  } catch {
    throw new PatientFoundationError(400, "PATIENT_CURSOR_INVALID", "Invalid page cursor. Reload the records.");
  }
}

type ReadAccess = {
  booking: Booking;
  allowed: boolean;
  isSeeker: boolean;
  isProvider: boolean;
  provider: Provider | null;
};

/** Caller must use the existing Case File authorization before entering here. */
export async function getBookingPatientRecord(
  access: ReadAccess, actorUserId: string, rawCursor?: string,
  database: Pick<Pool, "query"> = getPool(),
) {
  if (!access.allowed) throw new PatientFoundationError(403, "PATIENT_ACCESS_DENIED", "Access denied.");
  const booking = access.booking;
  const cursor = decodeCursor(rawCursor);
  const fallback = {
    id: null, perfusionPatientId: null, fullName: booking.patientName || null,
    age: booking.patientAge ?? null, sex: booking.patientGender || null,
    mobileNumbers: booking.patientContact ? [booking.patientContact] : [],
  };
  if (!booking.patientId) {
    return { patient: fallback, consultations: [], nextCursor: null, scope: "legacy-booking" as const };
  }
  const pool = database;
  // The stored link and hospital owner are mandatory. Never match names/phones or
  // fall back to an account-scoped clinical profile.
  const patient = (await pool.query(
    `SELECT p.id, p.perfusion_patient_id AS "perfusionPatientId", p.full_name AS "fullName", p.age, p.sex,
      ARRAY(SELECT n.phone_number FROM patient_phone_numbers n WHERE n.patient_id=p.id
        ORDER BY n.created_at,n.id) AS "mobileNumbers"
     FROM patients p WHERE p.id=$1 AND p.hospital_account_id=$2`,
    [booking.patientId, booking.userId],
  )).rows[0];
  if (!patient) throw new PatientFoundationError(404, "PATIENT_NOT_FOUND", "Linked patient record not found.");
  const rows = (await pool.query(
    `SELECT b.id, b.booking_number AS "consultationId", b.service_name AS "serviceName",
      b.provider_name AS "providerName", b.appointment_slot AS "appointmentSlot", b.status,
      b.created_at AS "createdAt",
      to_char(COALESCE(b.created_at,TIMESTAMP '1970-01-01'),'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"
     FROM bookings b WHERE b.patient_id=$1 AND b.user_id=$2 AND b.booking_type='consultation'
      AND b.id<>$3
      AND ($4::boolean OR EXISTS(SELECT 1 FROM providers pr WHERE pr.id=b.provider_id AND pr.user_id=$5))
      AND ($6::timestamptz IS NULL OR (COALESCE(b.created_at,TIMESTAMP '1970-01-01'),b.id) <
        ($6::timestamptz AT TIME ZONE 'UTC',$7::varchar))
     ORDER BY COALESCE(b.created_at,TIMESTAMP '1970-01-01') DESC,b.id DESC LIMIT 31`,
    [booking.patientId, booking.userId, booking.id, access.isSeeker || !access.isProvider,
      actorUserId, cursor?.at ?? null, cursor?.id ?? null],
  )).rows;
  const page = rows.slice(0, 30);
  const ids = page.map(row => row.id);
  // Text only: downloads still go through each existing participant-authorized
  // private attachment/PDF endpoint. No public links or signing rights are added.
  const advisories = ids.length ? (await pool.query(
    `SELECT id, booking_id AS "bookingId", author_user_id AS "authorUserId", narrative,
      attachment_ids AS "attachmentIds", authored_at AS "authoredAt"
     FROM case_file_advisories WHERE booking_id=ANY($1::varchar[])
     ORDER BY authored_at ASC,id ASC`, [ids],
  )).rows : [];
  const last = page.at(-1);
  return {
    patient,
    consultations: page.map(({ cursorAt: _cursorAt, ...row }) => ({
      ...row, createdAt: row.createdAt?.toISOString() ?? null,
      status: resolveConsultationLifecycle(row).status,
      advisories: advisories.filter(advisory => advisory.bookingId === row.id),
    })),
    nextCursor: rows.length > 30 && last
      ? Buffer.from(JSON.stringify({ at: last.cursorAt, id: last.id })).toString("base64url") : null,
    scope: access.isProvider ? "provider-participant" as const : "hospital" as const,
  };
}
