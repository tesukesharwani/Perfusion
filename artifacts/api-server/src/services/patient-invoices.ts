import { eq, asc } from "drizzle-orm";
import { patientInvoiceEvents, type PatientPricingSnapshot } from "@workspace/db";
import { getPool } from "../db";
import { PatientFoundationError, type PatientSql } from "./patient-access";
import { financialAudit, financialFingerprint, marginValues, paise, pricingDb, requireFinancialAdmin, rupees } from "./patient-pricing";

type InvoiceRow = {
  id: string; patientName: string; amount: string; basePrice: string; amountPaid: string;
  paymentStatus: string; snapshot: PatientPricingSnapshot; dueDate: Date | null; paidAt: Date | null;
};
async function invoiceRow(client: PatientSql, bookingId: string, lock = false): Promise<InvoiceRow> {
  const row = (await client.query<InvoiceRow>(`SELECT id, patient_name AS "patientName", amount,
    base_price AS "basePrice", amount_paid AS "amountPaid", payment_status AS "paymentStatus",
    patient_pricing_snapshot AS snapshot, due_date AS "dueDate", paid_at AS "paidAt" FROM bookings
    WHERE id = $1 AND patient_id IS NOT NULL${lock ? " FOR UPDATE" : ""}`, [bookingId])).rows[0];
  if (!row) throw new PatientFoundationError(404, "PATIENT_INVOICE_NOT_FOUND", "Patient-aware invoice not found. Legacy invoices keep their existing controls.");
  if (!row.snapshot || row.amount == null) throw new PatientFoundationError(409, "PATIENT_BILLING_PENDING", "Calculate pending billing before recording payments or changing an invoice.");
  return row;
}
async function invoiceResponse(client: PatientSql, bookingId: string) {
  const row = await invoiceRow(client, bookingId);
  const events = await pricingDb(client).select().from(patientInvoiceEvents)
    .where(eq(patientInvoiceEvents.bookingId, bookingId)).orderBy(asc(patientInvoiceEvents.createdAt), asc(patientInvoiceEvents.id));
  return {
    bookingId: row.id, patientName: row.patientName, category: row.snapshot.category,
    amount: row.amount, consultantPayout: row.basePrice, amountPaid: row.amountPaid,
    outstanding: rupees(paise(row.amount) - paise(row.amountPaid)), paymentStatus: row.paymentStatus,
    snapshot: row.snapshot, events,
  };
}
export async function getPatientInvoice(actorId: string, bookingId: string) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await requireFinancialAdmin(actorId, client);
    await invoiceRow(client, bookingId, true);
    const response = await invoiceResponse(client, bookingId);
    await client.query("COMMIT");
    return response;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

type EventInput = {
  kind: "invoice_adjustment" | "payout_adjustment" | "payment" | "payment_reversal";
  amount?: string; method?: "manual" | "cash" | "bank_transfer"; paymentEventId?: string;
  remarks: string; requestId: string;
};
export async function createInvoiceEvent(actorId: string, bookingId: string, input: EventInput) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await requireFinancialAdmin(actorId, client);
    if (input.remarks.trim().length < 3) throw new PatientFoundationError(400, "PATIENT_FINANCE_REMARKS_REQUIRED", "Enter meaningful remarks for this financial change.");
    const row = await invoiceRow(client, bookingId, true);
    const { requestId, ...fingerprintInput } = input;
    const fingerprint = financialFingerprint(fingerprintInput);
    const previous = (await client.query("SELECT request_fingerprint FROM patient_invoice_events WHERE booking_id = $1 AND request_id = $2", [bookingId, requestId])).rows[0];
    if (previous) {
      if (previous.request_fingerprint !== fingerprint) throw new PatientFoundationError(409, "PATIENT_FINANCE_RETRY_CHANGED", "Use a new request for changed financial details.");
      const result = await invoiceResponse(client, bookingId);
      await client.query("COMMIT"); return result;
    }
    let charge = paise(row.amount), payout = paise(row.basePrice), paid = paise(row.amountPaid);
    const before = { charge: rupees(charge), payout: rupees(payout), paid: rupees(paid) };
    let amount: number;
    let reversesEventId: string | null = null;
    if (input.kind === "payment_reversal") {
      if (!input.paymentEventId || input.amount != null) throw new PatientFoundationError(400, "PATIENT_PAYMENT_EVENT_REQUIRED", "Select the original payment to reverse; its complete amount is used.");
      const payment = (await client.query(
        "SELECT id, amount FROM patient_invoice_events WHERE id = $1 AND booking_id = $2 AND kind = 'payment'",
        [input.paymentEventId, bookingId],
      )).rows[0];
      const reversed = (await client.query("SELECT id FROM patient_invoice_events WHERE reverses_event_id = $1", [input.paymentEventId])).rows[0];
      if (!payment || reversed) throw new PatientFoundationError(409, "PATIENT_PAYMENT_REVERSAL_INVALID", "This payment does not belong to the invoice or has already been reversed.");
      amount = paise(payment.amount);
      if (amount > paid) throw new PatientFoundationError(409, "PATIENT_PAYMENT_BALANCE_INVALID", "The recorded payment balance is inconsistent. No reversal was saved.");
      paid -= amount; reversesEventId = payment.id;
    } else {
      if (input.paymentEventId) throw new PatientFoundationError(400, "PATIENT_PAYMENT_EVENT_INVALID", "A previous payment is only used for reversal.");
      amount = paise(input.amount);
      if (input.kind === "invoice_adjustment") {
        if (amount < paid) throw new PatientFoundationError(409, "PATIENT_INVOICE_BELOW_PAID", "The invoice cannot be reduced below the amount already paid. No credit or refund is available.");
        charge = amount;
      } else if (input.kind === "payout_adjustment") payout = amount;
      else {
        if (amount <= 0 || amount > charge - paid) throw new PatientFoundationError(409, "PATIENT_PAYMENT_EXCEEDS_DUE", "Payment must be positive and no greater than the outstanding amount.");
        paid += amount;
      }
    }
    const values = marginValues(charge, payout);
    const status = paid === charge ? "paid" : row.dueDate && row.dueDate.getTime() < Date.now() ? "overdue" : paid > 0 ? "partial" : "pending";
    await client.query(`UPDATE bookings SET amount = $2, base_price = $3, margin_amount = $4,
      margin_percent = $5, amount_paid = $6, payment_status = $7, paid_at = $8, updated_at = now() WHERE id = $1`,
      [bookingId, values.amount, values.basePrice, values.marginAmount, values.marginPercent, rupees(paid), status,
        status === "paid" ? row.paymentStatus === "paid" ? row.paidAt ?? new Date() : new Date() : null]);
    const [event] = await pricingDb(client).insert(patientInvoiceEvents).values({
      bookingId, kind: input.kind, amount: rupees(amount), method: input.kind === "payment" ? input.method ?? "manual" : null,
      reversesEventId, details: { before, after: { charge: rupees(charge), payout: rupees(payout), paid: rupees(paid) } },
      remarks: input.remarks, actorId, requestId, requestFingerprint: fingerprint,
    }).returning();
    await financialAudit(client, actorId, `patient_${input.kind}`, bookingId, event!);
    const response = await invoiceResponse(client, bookingId);
    await client.query("COMMIT");
    return response;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function recordInitialPatientPayment(client: PatientSql, bookingId: string, actorId: string, requestId: string, amount: string): Promise<void> {
  await requireFinancialAdmin(actorId, client);
  const [event] = await pricingDb(client).insert(patientInvoiceEvents).values({
    bookingId, kind: "payment", amount, method: "pay_now",
    details: { atBookingCreation: true }, remarks: "Admin confirmed payment received when creating this consultation.",
    actorId, requestId, requestFingerprint: financialFingerprint({ atBookingCreation: true, amount }),
  }).returning();
  await financialAudit(client, actorId, "patient_payment", bookingId, event!);
}
