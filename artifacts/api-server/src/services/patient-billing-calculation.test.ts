import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import { getPool } from "../db";
import { resolvePatientHospitalScope, PatientFoundationError } from "./patient-access";
import { calculatePatientBookingBilling } from "./patient-billing-calculation";

function fixture(options: { pricingFailure?: Error; history?: { id: string; appointmentSlot: string }[]; denied?: boolean } = {}) {
  const calls: string[] = [];
  const query = async (sql: string) => {
    calls.push(sql);
    if (sql.includes("current_setting")) return { rows: [{ timeout: "0" }] };
    if (sql.includes("FROM users")) return { rows: [{ id: "fixture-hospital", role: "care_seeker", isActive: !options.denied, approvalStatus: "approved" }] };
    if (sql.includes("FROM consultants")) return { rows: [{ id: "fixture-consultant" }] };
    if (sql.includes("FROM patient_pricing_actions")) {
      if (options.pricingFailure) throw options.pricingFailure;
      return { rows: [] };
    }
    if (sql.includes("FROM bookings")) return { rows: options.history ?? [] };
    return { rows: [] };
  };
  return { client: { query } as unknown as PoolClient, query, calls };
}

async function hospitalScope() {
  // Isolated unit process only: no authentication changes or database requests.
  const pool = getPool();
  const original = pool.query;
  pool.query = fixture().query as any;
  try { return await resolvePatientHospitalScope("fixture-hospital"); }
  finally { pool.query = original; }
}

test("valid dated slot calculates the existing charge without a quote token", async () => {
  const f = fixture();
  const result = await calculatePatientBookingBilling(await hospitalScope(), "fixture-patient",
    "fixture-consultant", "Fri, 9 Oct, 2026, 10:30 PM – 11:00 PM", f.client);
  assert.equal(result.pending, false);
  assert.equal(result.price?.amount, "1500.00");
  assert.equal(result.price?.basePrice, "1000.00");
  assert.equal(result.classification?.classificationScheduledStart.toISOString(), "2026-10-09T17:00:00.000Z");
});

test("invalid financial policy returns pending, not a zero charge", async () => {
  const f = fixture({ pricingFailure: new PatientFoundationError(409, "PATIENT_DISCOUNT_INVALID", "Fixture invalid discount") });
  const result = await calculatePatientBookingBilling(await hospitalScope(), "fixture-patient",
    "fixture-consultant", "9 Oct 2026, 10:30 PM", f.client);
  assert.equal(result.pending, true);
  assert.equal(result.price, null);
  assert.deepEqual(result.context.completedBookingIds, []);
  assert.ok(f.calls.includes("ROLLBACK TO SAVEPOINT patient_billing_calculation"));
});

test("SQL calculation failure rolls back only its savepoint", async () => {
  const f = fixture({ pricingFailure: new Error("Fixture missing pricing relation") });
  const result = await calculatePatientBookingBilling(await hospitalScope(), "fixture-patient",
    "fixture-consultant", "9 Oct 2026, 10:30 PM", f.client);
  assert.equal(result.pending, true);
  assert.deepEqual(f.calls.slice(-2), ["ROLLBACK TO SAVEPOINT patient_billing_calculation", "RELEASE SAVEPOINT patient_billing_calculation"]);
  assert.equal(f.calls.includes("ROLLBACK"), false);
});

test("ambiguous historical schedule preserves original completed identities for billing review", async () => {
  const f = fixture({ history: [{ id: "fixture-prior", appointmentSlot: "undated" }] });
  const result = await calculatePatientBookingBilling(await hospitalScope(), "fixture-patient",
    "fixture-consultant", "9 Oct 2026, 10:30 PM", f.client);
  assert.equal(result.pending, true);
  assert.deepEqual(result.context.completedBookingIds, ["fixture-prior"]);
});

test("authorization and invalid clinical schedules still reject instead of becoming pending billing", async () => {
  const scope = await hospitalScope();
  await assert.rejects(calculatePatientBookingBilling(scope, "fixture-patient", "fixture-consultant",
    "9 Oct 2026, 10:30 PM", fixture({ denied: true }).client), { code: "PATIENT_ACCESS_DENIED" });
  await assert.rejects(calculatePatientBookingBilling(scope, "fixture-patient", "fixture-consultant",
    "undated", fixture().client), { code: "PATIENT_CLASSIFICATION_SCHEDULE_REQUIRED" });
});
