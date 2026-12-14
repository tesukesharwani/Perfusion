import { summarizeEntitlements, type BillingRecord } from "@workspace/billing-presentation";

export type ProviderBillingSummary = {
  completed: number;
  total: number;
  unavailable: number;
  totalRecords?: number;
};

/**
 * Resolves Provider Billing summary totals (Completed, Entitlement, Unavailable):
 * - Uses the full-dataset server summary when available so totals remain 100%
 *   accurate even when only Page 1 of paginated records has been loaded.
 * - Falls back cleanly to computing from loaded items for legacy unpaginated responses.
 */
export function resolveProviderBillingSummary(
  loadedItems: ReadonlyArray<BillingRecord & { status?: string }>,
  serverSummary?: ProviderBillingSummary | null,
): ProviderBillingSummary {
  if (
    serverSummary &&
    typeof serverSummary.completed === "number" &&
    typeof serverSummary.total === "number" &&
    typeof serverSummary.unavailable === "number"
  ) {
    return serverSummary;
  }

  const completed = loadedItems.filter((item) =>
    ["paid", "completed"].includes((item.status || "").toLowerCase()),
  ).length;
  const earnings = summarizeEntitlements([...loadedItems]);
  return {
    completed,
    total: earnings.total,
    unavailable: earnings.unavailable,
    totalRecords: loadedItems.length,
  };
}
