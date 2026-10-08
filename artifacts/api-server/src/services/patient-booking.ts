import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { and, eq, getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolClient } from "pg";
import { z } from "zod/v4";
import { bookings, patients, caseFileSummaries, type Booking, type InsertBooking } from "@workspace/db";
import { getPool } from "../db";
import { PatientFoundationError, resolvePatientHospitalScope, type PatientHospitalScope, type PatientSql } from "./patient-access";
import { reservePatientIdentity, type ReservedPatientIdentity } from "./patient-id";
import { getPatient, createPatient, addPatientPhoneNumbers, validatePatientDraft, type PatientDraft } from "./patients";
import { registryContextForActor, requireActiveRegistry } from "./patient-registry";
import { buildConsultationCaseFileSummaryValues, type ConsultationClinicalFields } from "./consultation-clinical-information";
import { classifyPatientConsultation, stripPatientClassificationFields } from "./patient-consultation-classification";
import { resolvePatientPrice, paise } from "./patient-pricing";
import { recordInitialPatientPayment } from "./patient-invoices";

const selection = z.object({
  patientRegistryVersion: z.literal(2),
  patientPricingQuoteKey: z.string().length(64),
  patientRegistryRequestId: z.string().uuid(),
  selectedPatientId: z.string().uuid().nullable(),
  patientMobileNumbers: z.array(z.string()).max(39).optional(),
});
export type PatientBookingPlan = {
  scope: PatientHospitalScope; key: string; fingerprint: string; selectedPatientId: string | null;
  phones: string[]; draft?: PatientDraft; identity?: ReservedPatientIdentity;
  profile?: { fullName: string; age: number; sex: string };
  quoteKey: string;
};
// Both API pools are real node-postgres clients; this cast only bridges duplicated pg peer typings.
const patientDb = (client: PatientSql) => drizzle(client as any);
const patientJoin = and(eq(bookings.patientId, patients.id), eq(bookings.userId, patients.hospitalAccountId));

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function bookingPhones(body: Record<string, any>, additions: string[]): string[] {
  const values = [body.patientContact, ...additions].filter(v => typeof v === "string" && v.trim());
  return [...new Set(values.map(value => {
    let phone = value.trim().replace(/[\s().-]/g, "");
    if (/^[6-9][0-9]{9}$/.test(phone)) phone = `+91${phone}`;
    else if (/^91[6-9][0-9]{9}$/.test(phone)) phone = `+${phone}`;
    if (!/^\+[1-9][0-9]{6,14}$/.test(phone)) {
      throw new PatientFoundationError(400, "PATIENT_PHONE_INVALID", "Enter a valid Indian mobile number or an international number with its + country code.");
    }
    return phone;
  }))];
}

export function stripRegistryBookingFields(data: Record<string, any>): void {
  stripPatientClassificationFields(data);
  delete data.patientPricingSnapshot;
  delete data.patientPricingQuoteKey;
  for (const key of ["patientId", "perfusionPatientId", "selectedPatientId", "patientMobileNumbers",
    "patientRegistryVersion", "patientRegistryRequestId", "patientRegistryRequestFingerprint", "patientRegistryEnabled"]) delete data[key];
}

/** Reserve before the callback-device/user lock. Never reclaim a consumed number. */
export async function preparePatientBooking(actorId: string, body: Record<string, any>, adminHospitalId?: string): Promise<{ plan: PatientBookingPlan | null; replay?: Booking }> {
  if (body.bookingType !== "consultation") return { plan: null };
  if (body.parentBookingId) {
    const parent = (await getPool().query(
      "SELECT user_id, booking_type, patient_id FROM bookings WHERE id = $1", [body.parentBookingId],
    )).rows[0];
    if (!parent || parent.user_id !== (adminHospitalId || actorId) || parent.booking_type !== "consultation") {
      throw new PatientFoundationError(403, "PATIENT_LEGACY_BOOKING_ACCESS_DENIED", "The previous consultation does not belong to this hospital.");
    }
    if (parent.patient_id) {
      throw new PatientFoundationError(409, "PATIENT_LEGACY_ENTRY_UNSUPPORTED", "Use New Consultation and select this patient instead of the legacy follow-up link.");
    }
    // Keep the existing legacy follow-up path, including its eligibility and charges.
    return { plan: null };
  }
  const status = await registryContextForActor(actorId, adminHospitalId);
  if (!status.enabled) {
    if (body.patientRegistryVersion != null || body.selectedPatientId != null) {
      throw new PatientFoundationError(409, "PATIENT_REGISTRY_INACTIVE", "The patient workflow is not activated for this hospital. Refresh the booking form.");
    }
    return { plan: null };
  }
  if (!status.ready) throw new PatientFoundationError(409, "PATIENT_REGISTRY_NOT_READY", "Add the hospital City in Profile and ensure the account is approved before booking.");
  if (body.patientRegistryVersion !== 2 || !body.patientPricingQuoteKey) throw new PatientFoundationError(426, "PATIENT_CLIENT_UPDATE_REQUIRED", "Update the app or refresh the Web page to review the current patient consultation price.");
  const parsed = selection.safeParse(body);
  if (!parsed.success) throw new PatientFoundationError(400, "PATIENT_SELECTION_INVALID", "Choose an existing patient or New patient and retry the booking.");
  const scope = await resolvePatientHospitalScope(actorId, adminHospitalId);
  if (scope.actorUserId === scope.hospitalAccountId && body.paymentMethod === "pay_now") {
    throw new PatientFoundationError(403, "PATIENT_FINANCE_ADMIN_ONLY", "Patient-aware billing is read-only for Seekers. Admin records payments.");
  }
  const { patientRegistryRequestId, ...input } = body;
  // A refreshed server quote is not a new patient/consultation intent after a lost response.
  const intent = { ...input };
  for (const key of ["patientPricingQuoteKey", "amount", "basePrice", "marginPercent", "marginAmount",
    "amountPaid", "paymentStatus", "paidAt", "patientPricingSnapshot"]) delete intent[key];
  const plan: PatientBookingPlan = {
    scope, key: parsed.data.patientRegistryRequestId,
    fingerprint: createHash("sha256").update(canonical(intent)).digest("hex"),
    selectedPatientId: parsed.data.selectedPatientId,
    phones: bookingPhones(body, parsed.data.patientMobileNumbers || []),
    quoteKey: parsed.data.patientPricingQuoteKey,
  };
  const replay = await findPatientBookingReplay(plan);
  if (replay) return { plan, replay };
  if (plan.selectedPatientId) {
    // Preflight ownership without a long-lived connection; re-read under the final transaction.
    plan.profile = await getPatient(scope, plan.selectedPatientId);
  } else {
    plan.draft = validatePatientDraft({
      fullName: body.patientName, age: typeof body.patientAge === "number" ? body.patientAge :
        typeof body.patientAge === "string" && body.patientAge.trim() ? Number(body.patientAge) : NaN,
      sex: typeof body.patientGender === "string" ? body.patientGender.toLowerCase() : body.patientGender,
      mobileNumbers: plan.phones,
    });
    plan.identity = await reservePatientIdentity(scope);
  }
  return { plan };
}

export function applyPatientBookingSnapshot(plan: PatientBookingPlan | null, data: Record<string, any>): void {
  // Patient-aware classification must not let a client opt into legacy follow-up fees.
  if (plan) data.isFollowUp = false;
  if (plan?.profile) {
    data.patientName = plan.profile.fullName;
    data.patientAge = plan.profile.age;
    data.patientGender = plan.profile.sex;
  }
}

export async function findPatientBookingReplay(plan: PatientBookingPlan, client: PatientSql = getPool()): Promise<Booking | undefined> {
  await requireActiveRegistry(plan.scope, client);
  const [booking] = await patientDb(client).select({
    ...getTableColumns(bookings), perfusionPatientId: patients.perfusionPatientId,
  }).from(bookings).leftJoin(patients, patientJoin).where(and(
    eq(bookings.userId, plan.scope.hospitalAccountId), eq(bookings.patientRegistryRequestId, plan.key),
  )).limit(1);
  if (booking && booking.patientRegistryRequestFingerprint !== plan.fingerprint) {
    throw new PatientFoundationError(409, "PATIENT_BOOKING_RETRY_CHANGED", "This request key was already used for different booking details. Restart the booking submission.");
  }
  return booking;
}

/** Serialize only identical submissions, then recheck before callback/user row locks. */
export async function lockPatientBookingRequest(plan: PatientBookingPlan, client: PoolClient): Promise<Booking | undefined> {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`patient-booking:${plan.scope.hospitalAccountId}:${plan.key}`]);
  return findPatientBookingReplay(plan, client);
}

/** Caller owns transaction: patient + phones + booking + Case File commit together. */
export async function createPatientConsultationBooking(plan: PatientBookingPlan, data: InsertBooking, client: PoolClient, clinicalFields?: ConsultationClinicalFields): Promise<Booking> {
  await requireActiveRegistry(plan.scope, client);
  let profile: { id: string; fullName: string; age: number; sex: string; perfusionPatientId: string };
  if (plan.selectedPatientId) {
    const row = (await client.query(
      `SELECT id, full_name AS "fullName", age, sex, perfusion_patient_id AS "perfusionPatientId"
       FROM patients WHERE id = $1 AND hospital_account_id = $2 FOR SHARE`,
      [plan.selectedPatientId, plan.scope.hospitalAccountId],
    )).rows[0];
    if (!row) throw new PatientFoundationError(404, "PATIENT_NOT_FOUND", "Patient not found in this hospital.");
    profile = row;
    await addPatientPhoneNumbers(plan.scope, profile.id, plan.phones, client);
  } else {
    if (!plan.identity || !plan.draft) throw new PatientFoundationError(409, "PATIENT_RESERVATION_MISSING", "Restart the booking submission.");
    profile = await createPatient(plan.scope, plan.draft, { client, identity: plan.identity });
  }
  const transaction = patientDb(client);
  const classification = await classifyPatientConsultation(
    plan.scope, profile.id, data.serviceId, data.appointmentSlot, client,
  );
  const price = await resolvePatientPrice(plan.scope, data.serviceId!, plan.selectedPatientId,
    classification.consultationCategory, classification.classificationScheduledStart, client);
  if (price.quote.quoteKey !== plan.quoteKey) {
    throw new PatientFoundationError(409, "PATIENT_PRICE_QUOTE_CHANGED", "The consultation category or pricing has changed. Refresh the price, review it and submit again. Nothing was booked.");
  }
  const adminPaid = plan.scope.actorUserId !== plan.scope.hospitalAccountId && data.paymentMethod === "pay_now";
  const charge = paise(price.amount);
  const [booking] = await transaction.insert(bookings).values({
    ...data, userId: plan.scope.hospitalAccountId, patientId: profile.id,
    patientName: profile.fullName, patientAge: profile.age, patientGender: profile.sex,
    patientRegistryRequestId: plan.key, patientRegistryRequestFingerprint: plan.fingerprint,
    ...classification,
    amount: price.amount, basePrice: price.basePrice, marginAmount: price.marginAmount, marginPercent: price.marginPercent,
    patientPricingSnapshot: price.snapshot, amountPaid: adminPaid ? price.amount : "0.00",
    paymentStatus: adminPaid || charge === 0 ? "paid" : "pending", paidAt: adminPaid || charge === 0 ? new Date() : null,
    paymentMethod: adminPaid ? "pay_now" : "pay_later",
  } as typeof bookings.$inferInsert).returning();
  if (adminPaid && charge > 0) await recordInitialPatientPayment(client, booking!.id, plan.scope.actorUserId, plan.key, price.amount);
  if (clinicalFields) {
    await transaction.insert(caseFileSummaries).values({
      id: randomUUID(), bookingId: booking!.id, ...buildConsultationCaseFileSummaryValues(booking!, clinicalFields),
    });
  }
  return { ...booking!, perfusionPatientId: profile.perfusionPatientId };
}
