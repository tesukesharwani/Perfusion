import type { PoolClient } from "pg";
import type { Booking } from "@workspace/db";
import { getPool } from "../db";
import { logger } from "../lib/logger";
import { authorizePatientScope, PatientFoundationError, resolvePatientHospitalScope, type PatientHospitalScope } from "./patient-access";
import { classifyPatientConsultation } from "./patient-consultation-classification";
import { resolvePatientPrice, requireFinancialAdmin, financialAudit } from "./patient-pricing";

/** Existing financial records are unchanged; an unknown charge is NULL, never zero. */
export async function ensurePendingPatientBillingSchema() {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS billing_calculation_status varchar(16) NOT NULL DEFAULT 'calculated'");
    await client.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS billing_calculation_context jsonb");
    await client.query("ALTER TABLE bookings ALTER COLUMN amount DROP NOT NULL");
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function calculatePatientBookingBilling(
  scope: PatientHospitalScope, patientId: string, consultantId: string,
  appointmentSlot: string, client: PoolClient,
  savedContext?: NonNullable<Booking["billingCalculationContext"]>,
  savedClassification?: Awaited<ReturnType<typeof classifyPatientConsultation>>,
) {
  let context = savedContext ?? { appointmentSlot, completedBookingIds: null as string[] | null };
  let classification: Awaited<ReturnType<typeof classifyPatientConsultation>> | null = null;
  await client.query("SAVEPOINT patient_billing_calculation");
  try {
    const previousTimeout = (await client.query<{ timeout: string }>(
      "SELECT current_setting('statement_timeout') AS timeout",
    )).rows[0]!.timeout;
    // A locked/broken financial query must not suspend clinical booking indefinitely.
    await client.query("SELECT set_config('statement_timeout', '2000', true)");
    if (!savedContext) {
      const previous = await client.query<{ id: string }>(
        `SELECT id FROM bookings WHERE user_id = $1 AND patient_id = $2
         AND service_id = $3 AND booking_type = 'consultation' AND status = 'completed'`,
        [scope.hospitalAccountId, patientId, consultantId],
      );
      context = { appointmentSlot, completedBookingIds: previous.rows.map(row => row.id) };
    }
    if (context.completedBookingIds === null) {
      throw new PatientFoundationError(409, "PATIENT_BILLING_HISTORY_UNAVAILABLE", "The original billing history needs Admin review.");
    }
    // Retry uses the completed consultations that existed at creation, not later completions.
    if (savedClassification) {
      await authorizePatientScope(scope, client, true);
      if (!consultantId || !(await client.query("SELECT id FROM consultants WHERE id = $1", [consultantId])).rows[0]) {
        throw new PatientFoundationError(400, "PATIENT_CLASSIFICATION_CONSULTANT_REQUIRED", "Select an individual consultant.");
      }
    }
    classification = savedClassification ?? await classifyPatientConsultation(scope, patientId, consultantId,
      context.appointmentSlot, client, context.completedBookingIds);
    const price = await resolvePatientPrice(scope, consultantId, patientId,
      classification.consultationCategory, classification.classificationScheduledStart, client);
    await client.query("SELECT set_config('statement_timeout', $1, true)", [previousTimeout]);
    await client.query("RELEASE SAVEPOINT patient_billing_calculation");
    return { classification, price, context, pending: false as const };
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT patient_billing_calculation");
    await client.query("RELEASE SAVEPOINT patient_billing_calculation");
    // Authorization failures are never converted into successful clinical bookings.
    if (error instanceof PatientFoundationError && [401, 403, 404].includes(error.status)) throw error;
    if (error instanceof PatientFoundationError && [
      "PATIENT_CLASSIFICATION_SCHEDULE_REQUIRED", "PATIENT_CLASSIFICATION_CONSULTANT_REQUIRED",
    ].includes(error.code)) throw error;
    logger.warn({ code: error instanceof PatientFoundationError ? error.code : "BILLING_CALCULATION_FAILED" },
      "Consultation billing is pending; clinical booking remains independent");
    return { classification, price: null, context, pending: true as const };
  }
}

/** Active Admin only; resolving the same booking is idempotent and creates no payment. */
export async function retryPendingPatientBilling(actorId: string, bookingId: string) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await requireFinancialAdmin(actorId, client);
    const row = (await client.query(
      `SELECT id, user_id, patient_id, service_id, billing_calculation_status, billing_calculation_context,
              consultation_category, follow_up_previous_booking_id, consultation_classified_at,
              classification_scheduled_start, classification_previous_start
       FROM bookings WHERE id = $1 AND patient_id IS NOT NULL FOR UPDATE`, [bookingId],
    )).rows[0];
    if (!row) throw new PatientFoundationError(404, "PATIENT_INVOICE_NOT_FOUND", "Patient consultation not found.");
    if (row.billing_calculation_status === "pending") {
      const scope = await resolvePatientHospitalScope(actorId, row.user_id);
      const savedClassification = (row.consultation_category === "first" || row.consultation_category === "follow_up") &&
        row.classification_scheduled_start && row.consultation_classified_at ? {
          consultationCategory: row.consultation_category as "first" | "follow_up",
          followUpPreviousBookingId: row.follow_up_previous_booking_id ?? null,
          consultationClassifiedAt: new Date(row.consultation_classified_at),
          classificationScheduledStart: new Date(row.classification_scheduled_start),
          classificationPreviousStart: row.classification_previous_start ? new Date(row.classification_previous_start) : null,
        } : undefined;
      const result = await calculatePatientBookingBilling(scope, row.patient_id, row.service_id,
        row.billing_calculation_context?.appointmentSlot ?? "", client, row.billing_calculation_context, savedClassification);
      if (result.pending) throw new PatientFoundationError(409, "PATIENT_BILLING_PENDING", "Billing could not be calculated. Correct the pricing or historical schedule and retry; the consultation remains booked.");
      const { classification: c, price: p } = result;
      await client.query(
        `UPDATE bookings SET amount = $2, base_price = $3, margin_amount = $4, margin_percent = $5,
         patient_pricing_snapshot = $6, billing_calculation_status = 'calculated', billing_calculation_context = NULL,
         consultation_category = $7, follow_up_previous_booking_id = $8, consultation_classified_at = $9,
         classification_scheduled_start = $10, classification_previous_start = $11,
         payment_status = CASE WHEN $2::numeric = 0 THEN 'paid' WHEN due_date < now() THEN 'overdue' ELSE 'pending' END,
         paid_at = CASE WHEN $2::numeric = 0 THEN now() ELSE NULL END, updated_at = now() WHERE id = $1`,
        [bookingId, p.amount, p.basePrice, p.marginAmount, p.marginPercent, p.snapshot,
          c.consultationCategory, c.followUpPreviousBookingId, c.consultationClassifiedAt,
          c.classificationScheduledStart, c.classificationPreviousStart],
      );
      await financialAudit(client, actorId, "patient_billing_calculated", bookingId, { snapshot: p.snapshot });
    }
    await client.query("COMMIT");
    return { bookingId, billingCalculationStatus: "calculated" as const };
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
