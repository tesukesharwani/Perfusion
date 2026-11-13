import test from "node:test";
import assert from "node:assert/strict";
import { billingAmount, billingAmountText, consultationLabel, summarizeEntitlements } from "../index.js";

const booking = (values = {}) => ({
  bookingType: "consultation", amount: "1500.00", basePrice: "1000.00",
  consultationCategory: "first", patientId: "synthetic-patient", isFollowUp: false,
  paymentStatus: "pending", billingCalculationStatus: "calculated", ...values,
});

for (const [category, charge, payout] of [["first", 1500, 1000], ["follow_up", 1250, 750]]) {
  test(`${category}: saved Seeker charge and Provider entitlement stay separate`, () => {
    const record = booking({ consultationCategory: category, amount: String(charge), basePrice: String(payout) });
    assert.equal(billingAmount(record), charge);
    assert.equal(billingAmount(record, true), payout);
    assert.equal(charge - payout, 500);
    assert.equal(consultationLabel(record), category === "first" ? "First" : "Follow-up");
  });
}

test("current revisions and custom/historical values never fall back to original snapshots", () => {
  for (const [amount, basePrice] of [["1420.00", "925.50"], ["820", "640"], ["0", "0"]]) {
    const record = booking({ amount, basePrice, patientPricingSnapshot: { category: "first", customerCharge: "1500", consultantPayout: "1000" } });
    const before = structuredClone(record);
    assert.equal(billingAmount(record), Number(amount));
    assert.equal(billingAmount(record, true), Number(basePrice));
    assert.deepEqual(record, before);
  }
});

test("missing, blank, invalid and pending payouts never become charges or zero", () => {
  for (const basePrice of [null, undefined, "", " ", "invalid", "Infinity", -1]) {
    const record = booking({ basePrice });
    assert.equal(billingAmount(record, true), null);
    assert.equal(billingAmountText(record, true), "Payout unavailable");
    assert.equal(billingAmount(record), 1500);
  }
  const pending = booking({ billingCalculationStatus: "pending", basePrice: "999", amount: "1500" });
  assert.equal(billingAmount(pending, true), null);
  assert.equal(billingAmountText(pending, true), "Billing pending");
  assert.equal(billingAmount(pending), null);
});

test("explicit string/numeric zero is available, not a missing payout", () => {
  for (const value of ["0.00", 0]) {
    assert.equal(billingAmount(booking({ basePrice: value }), true), 0);
    assert.equal(billingAmountText(booking({ basePrice: value }), true), "₹0.00");
  }
});

test("totals include known values only and do not claim disbursement from payment status", () => {
  const records = [
    booking({ paymentStatus: "paid" }),
    booking({ amount: "1250", basePrice: "750", consultationCategory: "follow_up" }),
    booking({ basePrice: null, paymentStatus: "paid" }),
    booking({ basePrice: "0", paymentStatus: "paid" }),
    booking({ billingCalculationStatus: "pending", basePrice: "999" }),
  ];
  assert.deepEqual(summarizeEntitlements(records), { total: 1750, customerPaid: 1000, customerUnpaid: 750, unavailable: 2 });
  assert.deepEqual(summarizeEntitlements([booking({ basePrice: null })]), { total: 0, customerPaid: 0, customerUnpaid: 0, unavailable: 1 });
});

test("saved patient category overrides contradictory legacy flags; unresolved stays unresolved", () => {
  assert.equal(consultationLabel(booking({ consultationCategory: "follow_up", isFollowUp: false })), "Follow-up");
  assert.equal(consultationLabel(booking({ consultationCategory: "first", isFollowUp: true })), "First");
  assert.equal(consultationLabel(booking({ consultationCategory: null, patientPricingSnapshot: null, isFollowUp: true })), null);
  assert.equal(consultationLabel(booking({ consultationCategory: null, patientPricingSnapshot: { category: "follow_up" } })), "Follow-up");
  assert.equal(consultationLabel({ bookingType: "consultation", isFollowUp: true }), "Follow-up");
  assert.equal(consultationLabel({ bookingType: "lab", isFollowUp: true }), null);
});

test("legacy non-consultation earnings fallback stays unchanged", () => {
  for (const bookingType of ["lab", "teleradiology"]) {
    assert.equal(billingAmount({ bookingType, amount: "600", basePrice: "400" }, true), 400);
    assert.equal(billingAmount({ bookingType, amount: "600", basePrice: null }, true), 600);
  }
});
