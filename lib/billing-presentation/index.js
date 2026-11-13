/** Presentation only. Never prices a booking or mutates its financial record. */
export function moneyValue(value) {
  if (value == null || (typeof value !== "number" && typeof value !== "string") ||
      (typeof value === "string" && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function providerEntitlement(record) {
  if (record.bookingType === "consultation") {
    return record.billingCalculationStatus === "pending" ? null : moneyValue(record.basePrice);
  }
  // Preserve the existing earnings convention for lab/teleradiology.
  return moneyValue(record.basePrice || record.amount);
}

export function billingAmount(record, provider = false) {
  if (provider) return providerEntitlement(record);
  return record.billingCalculationStatus === "pending" ? null : moneyValue(record.amount);
}

export function billingAmountText(record, provider = false) {
  const amount = billingAmount(record, provider);
  if (amount != null) return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return record.billingCalculationStatus === "pending" ? "Billing pending" :
    provider ? "Payout unavailable" : "Charge unavailable";
}

export function summarizeEntitlements(records) {
  let total = 0, customerPaid = 0, unavailable = 0;
  for (const record of records) {
    const amount = providerEntitlement(record);
    if (amount == null) { unavailable++; continue; }
    total += amount;
    if (record.paymentStatus === "paid") customerPaid += amount;
  }
  return { total, customerPaid, customerUnpaid: total - customerPaid, unavailable };
}

/** Saved classification wins over the unrelated legacy flag; no date/price inference. */
export function consultationLabel(record) {
  if (record.bookingType && record.bookingType !== "consultation") return null;
  const category = record.consultationCategory ?? record.patientPricingSnapshot?.category;
  if (category === "first") return "First";
  if (category === "follow_up") return "Follow-up";
  if (record.patientId || record.perfusionPatientId) return null;
  return record.isFollowUp === true ? "Follow-up" : null;
}
