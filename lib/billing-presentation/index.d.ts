export type BillingRecord = {
  bookingType?: string | null;
  amount?: string | number | null;
  basePrice?: string | number | null;
  billingCalculationStatus?: string | null;
  paymentStatus?: string | null;
  patientId?: string | null;
  perfusionPatientId?: string | null;
  consultationCategory?: string | null;
  patientPricingSnapshot?: { category?: string | null } | null;
  isFollowUp?: boolean | null;
};
export function moneyValue(value: unknown): number | null;
export function providerEntitlement(record: BillingRecord): number | null;
export function billingAmount(record: BillingRecord, provider?: boolean): number | null;
export function billingAmountText(record: BillingRecord, provider?: boolean): string;
export function summarizeEntitlements(records: readonly BillingRecord[]): {
  total: number; customerPaid: number; customerUnpaid: number; unavailable: number;
};
export function consultationLabel(record: BillingRecord): "First" | "Follow-up" | null;
