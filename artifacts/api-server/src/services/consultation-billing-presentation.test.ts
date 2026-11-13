import assert from "node:assert/strict";
import test from "node:test";
import { resolvePatientPrice } from "./patient-pricing";
import type { PatientHospitalScope, PatientSql } from "./patient-access";
import { billingAmount, summarizeEntitlements } from "@workspace/billing-presentation";

// Entirely synthetic query adapter; no pool or payment service is called.
const scope = { hospitalAccountId: "synthetic-hospital" } as PatientHospitalScope;
const client = (rows: object[] = []) => ({
  query: async (sql: string) => {
    assert.match(sql, /patient_pricing_actions/);
    return { rows };
  },
}) as unknown as PatientSql;

for (const [category, charge, payout] of [
  ["first", "1500.00", "1000.00"], ["follow_up", "1250.00", "750.00"],
] as const) {
  test(`server defaults and client mapping agree for ${category}`, async () => {
    const price = await resolvePatientPrice(scope, "synthetic-consultant", "synthetic-patient",
      category, new Date("2026-10-01T10:00:00Z"), client());
    assert.equal(price.amount, charge);
    assert.equal(price.basePrice, payout);
    assert.equal(price.marginAmount, "500.00");
    assert.equal(price.snapshot.category, category);
    assert.equal(billingAmount({ ...price, bookingType: "consultation" }), Number(charge));
    assert.equal(billingAmount({ ...price, bookingType: "consultation" }, true), Number(payout));
  });
}

test("consultant override and discounted policy stay independent, including zero", async () => {
  for (const consultant_payout of ["925.50", "0.00"]) {
    const price = await resolvePatientPrice(scope, "synthetic-consultant", "synthetic-patient", "first",
      new Date("2026-10-01T10:00:00Z"), client([
        { scope: "global", id: "synthetic-policy", customer_charge: "1500.00", consultant_payout: "1000.00",
          discount_type: "fixed", discount_value: "100.00" },
        { scope: "consultant", id: "synthetic-override", consultant_payout },
      ]));
    assert.equal(price.amount, "1400.00");
    assert.equal(price.basePrice, consultant_payout);
    assert.equal(summarizeEntitlements([{ ...price, bookingType: "consultation" }]).total, Number(consultant_payout));
  }
});
