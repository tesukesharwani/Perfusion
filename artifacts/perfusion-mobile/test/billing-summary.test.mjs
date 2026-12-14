import assert from "node:assert/strict";
import test from "node:test";
import { resolveProviderBillingSummary } from "../lib/billing-summary.ts";

test("uses full-dataset server summary on page 1 even when only a subset of records is loaded", () => {
  const pageOneItems = [
    { status: "completed", providerAmount: "500.00", paymentStatus: "paid" },
  ];
  const serverSummary = {
    completed: 42,
    total: 28500,
    unavailable: 3,
    totalRecords: 50,
  };

  const resolved = resolveProviderBillingSummary(pageOneItems, serverSummary);
  assert.deepEqual(resolved, serverSummary);
});

test("falls back cleanly to local calculation when server summary is absent (legacy response)", () => {
  const items = [
    { status: "completed", providerAmount: "600.00", paymentStatus: "paid" },
    { status: "paid", providerAmount: "400.00", paymentStatus: "paid" },
    { status: "scheduled", providerAmount: null, paymentStatus: "pending" },
  ];

  const resolved = resolveProviderBillingSummary(items, undefined);
  assert.equal(resolved.completed, 2);
  assert.equal(resolved.totalRecords, 3);
  assert.equal(typeof resolved.total, "number");
  assert.equal(typeof resolved.unavailable, "number");
});
