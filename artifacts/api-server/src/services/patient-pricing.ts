import { createHash } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { patientPricingActions, auditLog, type PatientPricingSnapshot } from "@workspace/db";
import { getPool } from "../db";
import { PatientFoundationError, type PatientHospitalScope, type PatientSql } from "./patient-access";

export const pricingDb = (client: PatientSql) => drizzle(client as any);
export function financialFingerprint(value: object): string {
  return createHash("sha256").update(JSON.stringify(value, Object.keys(value).sort())).digest("hex");
}
export function paise(value: unknown): number {
  if (typeof value !== "string" || !/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) {
    throw new PatientFoundationError(400, "PATIENT_MONEY_INVALID", "Enter an INR amount with at most two decimal places.");
  }
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export const rupees = (value: number): string => (value / 100).toFixed(2);
export async function requireFinancialAdmin(actorId: string, client: PatientSql): Promise<void> {
  const row = (await client.query("SELECT id FROM users WHERE id = $1 AND role = 'admin' AND is_active = true FOR SHARE", [actorId])).rows[0];
  if (!row) throw new PatientFoundationError(403, "PATIENT_FINANCE_ADMIN_ONLY", "Only an active Admin can change financial records.");
}
export function marginValues(charge: number, payout: number) {
  return { amount: rupees(charge), basePrice: rupees(payout), marginAmount: rupees(charge - payout),
    marginPercent: (payout ? ((charge - payout) / payout) * 100 : 0).toFixed(2) };
}
export async function financialAudit(client: PatientSql, actorId: string, action: string, entityId: string, details: object): Promise<void> {
  await pricingDb(client).insert(auditLog).values({
    userId: actorId, action, entityType: "patient_finance", entityId, details: JSON.stringify(details),
  });
}

export async function resolvePatientPrice(
  scope: PatientHospitalScope, consultantId: string, patientId: string | null,
  category: "first" | "follow_up", scheduledStart: Date, client: PatientSql,
) {
  const rows = (await client.query(
    `SELECT * FROM (SELECT DISTINCT ON (scope) * FROM patient_pricing_actions
     WHERE category = $3 AND (
       (scope = 'global' AND scope_id IS NULL) OR
       (scope = 'hospital' AND scope_id = $1) OR (scope = 'consultant' AND scope_id = $2))
     ORDER BY scope, created_at DESC, version DESC) latest
     ORDER BY created_at DESC, version DESC`,
    [scope.hospitalAccountId, consultantId, category],
  )).rows;
  const policy = rows.find(row => row.scope !== "consultant");
  const override = rows.find(row => row.scope === "consultant");
  const undiscounted = policy ? paise(policy.customer_charge) : category === "first" ? 150000 : 125000;
  const payout = override ? paise(override.consultant_payout) : policy ? paise(policy.consultant_payout) : category === "first" ? 100000 : 75000;
  const discountType = policy?.discount_type ?? "none";
  const discountValue = policy?.discount_value ?? "0.00";
  const discount = discountType === "fixed" ? paise(discountValue) :
    discountType === "percentage" ? Math.round(undiscounted * paise(discountValue) / 10000) : 0;
  if (discount > undiscounted) throw new PatientFoundationError(409, "PATIENT_DISCOUNT_INVALID", "The configured discount exceeds the consultation charge. Ask Admin to correct it.");
  const snapshot: PatientPricingSnapshot = {
    category, customerCharge: rupees(undiscounted - discount), consultantPayout: rupees(payout),
    undiscountedCharge: rupees(undiscounted), discountType, discountValue,
    pricingActionId: policy?.id ?? null, consultantActionId: override?.id ?? null,
  };
  const quoteKey = financialFingerprint({
    hospital: scope.hospitalAccountId, consultant: consultantId, patient: patientId,
    scheduledStart: scheduledStart.toISOString(), category, charge: snapshot.customerCharge,
    pricingAction: snapshot.pricingActionId, consultantAction: snapshot.consultantActionId, payout: snapshot.consultantPayout,
  });
  return { snapshot, quote: { category, customerCharge: snapshot.customerCharge, quoteKey },
    ...marginValues(undiscounted - discount, payout) };
}

type ActionInput = {
  scope: "global" | "hospital" | "consultant"; scopeId?: string | null;
  category: "first" | "follow_up"; customerCharge?: string | null; consultantPayout: string;
  discountType: "none" | "fixed" | "percentage"; discountValue: string; remarks: string; requestId: string;
};
export async function createPricingAction(actorId: string, input: ActionInput) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await requireFinancialAdmin(actorId, client);
    if (input.remarks.trim().length < 3) throw new PatientFoundationError(400, "PATIENT_FINANCE_REMARKS_REQUIRED", "Enter meaningful remarks for this pricing action.");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`patient-pricing:${actorId}:${input.requestId}`]);
    const { requestId, ...fingerprintInput } = input;
    const fingerprint = financialFingerprint(fingerprintInput);
    const previous = (await client.query("SELECT id, request_fingerprint FROM patient_pricing_actions WHERE actor_id = $1 AND request_id = $2", [actorId, requestId])).rows[0];
    if (previous) {
      if (previous.request_fingerprint !== fingerprint) throw new PatientFoundationError(409, "PATIENT_FINANCE_RETRY_CHANGED", "Use a new request for changed financial details.");
      const result = await pricingDb(client).select().from(patientPricingActions).where(eq(patientPricingActions.id, previous.id)).limit(1);
      await client.query("COMMIT");
      return result[0]!;
    }
    const payout = paise(input.consultantPayout);
    const discount = paise(input.discountValue);
    if (input.scope === "global" && input.scopeId) throw new PatientFoundationError(400, "PATIENT_PRICE_SCOPE_INVALID", "Global pricing cannot specify a hospital or consultant.");
    if (input.scope !== "global") {
      const table = input.scope === "hospital" ? "users" : "consultants";
      const target = (await client.query(`SELECT id FROM ${table} WHERE id = $1${input.scope === "hospital" ? " AND role = 'care_seeker'" : ""}`, [input.scopeId])).rows[0];
      if (!target) throw new PatientFoundationError(400, "PATIENT_PRICE_SCOPE_INVALID", "Select a valid hospital account or individual consultant.");
    }
    if (input.scope === "consultant" && (input.customerCharge != null || input.discountType !== "none" || discount !== 0)) {
      throw new PatientFoundationError(400, "PATIENT_PAYOUT_SCOPE_INVALID", "Consultant configuration changes payout only, not Seeker charges or discounts.");
    }
    const charge = input.scope === "consultant" ? null : paise(input.customerCharge);
    if ((input.discountType === "none" && discount !== 0) ||
      (input.discountType === "percentage" && discount > 10000) ||
      (input.discountType === "fixed" && charge != null && discount > charge)) {
      throw new PatientFoundationError(400, "PATIENT_DISCOUNT_INVALID", "Use zero for no discount, at most 100% for a percentage, or a fixed amount no greater than the charge.");
    }
    const [saved] = await pricingDb(client).insert(patientPricingActions).values({
      ...input, scopeId: input.scope === "global" ? null : input.scopeId,
      customerCharge: charge == null ? null : rupees(charge), consultantPayout: rupees(payout),
      discountValue: rupees(discount), actorId, requestFingerprint: fingerprint,
    }).returning();
    await financialAudit(client, actorId, "patient_pricing_action", saved!.id, saved!);
    await client.query("COMMIT");
    return saved!;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

export async function listPricingActions(actorId: string) {
  const client = await getPool().connect();
  try {
    await requireFinancialAdmin(actorId, client);
    // Drizzle uses camelCase and numeric identity versions in the public contract.
    return await pricingDb(client).select().from(patientPricingActions).orderBy(desc(patientPricingActions.createdAt), desc(patientPricingActions.version)).limit(200);
  } finally { client.release(); }
}
