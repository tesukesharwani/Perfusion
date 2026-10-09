import type { PoolClient } from "pg";
import { authorizePatientScope, PatientFoundationError, type PatientHospitalScope } from "./patient-access";
import { parseConsultationStart } from "./consultation-lifecycle";

const FOLLOW_UP_WINDOW_MS = 168 * 60 * 60 * 1000;
const CLASSIFICATION_FIELDS = [
  "consultationCategory", "followUpPreviousBookingId", "consultationClassifiedAt",
  "classificationScheduledStart", "classificationPreviousStart",
  "patientPricingSnapshot",
] as const;

export function stripPatientClassificationFields(data: Record<string, unknown>): void {
  for (const field of CLASSIFICATION_FIELDS) delete data[field];
}

/** A booking-time decision, not a legacy isFollowUp/pricing override. */
export async function classifyPatientConsultation(
  scope: PatientHospitalScope,
  patientId: string | null,
  consultantId: string | null | undefined,
  appointmentSlot: string | null | undefined,
  client: PoolClient,
  completedBookingIds?: string[],
) {
  await authorizePatientScope(scope, client, true);
  const startsAt = parseConsultationStart(appointmentSlot);
  if (!startsAt || !consultantId) {
    throw new PatientFoundationError(400, "PATIENT_CLASSIFICATION_SCHEDULE_REQUIRED",
      "A dated consultation slot and an individual consultant are required for patient-aware booking.");
  }
  // service_id is the individual consultant profile, never a provider/hospital/specialty ID.
  const consultant = (await client.query("SELECT id FROM consultants WHERE id = $1", [consultantId])).rows[0];
  if (!consultant) throw new PatientFoundationError(400, "PATIENT_CLASSIFICATION_CONSULTANT_REQUIRED", "Select an individual consultant.");
  const completed = patientId ? (await client.query<{ id: string; appointmentSlot: string | null }>(
    `SELECT id, appointment_slot AS "appointmentSlot" FROM bookings
     WHERE user_id = $1 AND patient_id = $2 AND service_id = $3
       AND booking_type = 'consultation'
       AND (($4::text[] IS NULL AND status = 'completed') OR id = ANY($4::text[]))
     ORDER BY id FOR SHARE`,
    [scope.hospitalAccountId, patientId, consultantId, completedBookingIds ?? null],
  )).rows : [];
  let previous: { id: string; startsAt: Date } | null = null;
  for (const booking of completed) {
    // Read the actual saved schedule, including later legitimate rescheduling.
    // Never substitute createdAt, completion time, server/device "today" or a weekday guess.
    const earlierStart = parseConsultationStart(booking.appointmentSlot);
    if (!earlierStart) {
      throw new PatientFoundationError(409, "PATIENT_CLASSIFICATION_HISTORY_SCHEDULE_INVALID",
        "A completed consultation for this patient has no valid dated schedule. Ask Admin to correct it before booking.");
    }
    const elapsed = startsAt.getTime() - earlierStart.getTime();
    if (elapsed <= 0 || elapsed > FOLLOW_UP_WINDOW_MS) continue;
    if (!previous || earlierStart.getTime() > previous.startsAt.getTime()) {
      previous = { id: booking.id, startsAt: earlierStart };
    }
  }
  return {
    consultationCategory: previous ? "follow_up" as const : "first" as const,
    followUpPreviousBookingId: previous?.id ?? null,
    consultationClassifiedAt: new Date(),
    classificationScheduledStart: startsAt,
    classificationPreviousStart: previous?.startsAt ?? null,
  };
}
