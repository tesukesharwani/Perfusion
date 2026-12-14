import { Feather } from "@expo/vector-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import React, { useMemo } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/contexts/AuthContext";
import { BrandMark } from "@/components/BrandMark";
import { ScreenHeading } from "@/components/ScreenHeading";
import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import { isSeekerRole } from "@/lib/mobile-models";
import { resolveProviderBillingSummary, type ProviderBillingSummary } from "@/lib/billing-summary";
import { billingAmountText, consultationLabel, type BillingRecord } from "@workspace/billing-presentation";

type Invoice = BillingRecord & {
  id: string;
  invoiceNumber?: string;
  status?: string;
  paymentStatus?: string;
  totalAmount?: string | number;
  amount?: string | number | null;
  billingCalculationStatus?: "pending" | "calculated";
  patientId?: string | null;
  amountPaid?: string | number;
  outstanding?: string | number;
  createdAt?: string;
  patientName?: string;
  patientPricingSnapshot?: { category: "first" | "follow_up"; customerCharge: string } | null;
};

const BILLING_PAGE_SIZE = 25;

type PaginatedInvoices = {
  items: Invoice[];
  nextCursor: string | null;
  hasMore: boolean;
  summary?: ProviderBillingSummary;
};

export default function BillingScreen() {
  const palette = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const seeker = isSeekerRole(user?.role);
  const query = useInfiniteQuery<PaginatedInvoices>({
    queryKey: ["mobile-billing-paginated", user?.role],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const base = seeker ? "/api/billing/my-invoices" : "/api/billing/provider-earnings";
      const params = new URLSearchParams({ limit: String(BILLING_PAGE_SIZE) });
      if (typeof pageParam === "string" && pageParam) params.set("cursor", pageParam);
      const response = await apiFetch(`${base}?${params.toString()}`);
      if (!response.ok) throw new Error("Unable to load billing");
      const data = await response.json();
      if (Array.isArray(data)) {
        return { items: data as Invoice[], nextCursor: null, hasMore: false };
      }
      return data as PaginatedInvoices;
    },
    getNextPageParam: (lastPage) => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: !!user?.role,
  });
  const items = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const seen = new Set<string>();
    const merged: Invoice[] = [];
    for (const page of pages) {
      for (const item of page.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
    }
    return merged;
  }, [query.data]);
  const summary = useMemo(
    () => resolveProviderBillingSummary(items, query.data?.pages[0]?.summary),
    [items, query.data?.pages],
  );
  const completed = summary.completed;
  const earnings = summary;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={[styles.container, { paddingTop: Platform.OS === "web" ? 78 : insets.top + 20, paddingBottom: Platform.OS === "web" ? 125 : insets.bottom + 100 }]}
    >
      <View style={styles.brandRow}><BrandMark compact /></View>
      <ScreenHeading title="Billing" subtitle={seeker ? "Invoices and payment history" : "Provider earnings entitlements"} />
      {!seeker && (
        <View style={styles.stats}>
          <Stat label="Completed" value={String(completed)} icon="check-circle" />
          <Stat label="Entitlement" value={`₹${earnings.total.toLocaleString("en-IN")}`} icon="trending-up" />
          <Stat label="Unavailable" value={String(earnings.unavailable)} icon="clock" />
        </View>
      )}
      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>{seeker ? "Your invoices" : "Transactions"}</Text>
      {items.some(item => item.billingCalculationStatus === "pending") && <Text style={[styles.rowMeta, { color: palette.mutedForeground }]}>Pending billing is excluded from totals.</Text>}
      {!seeker && <Text style={[styles.rowMeta, { color: palette.mutedForeground }]}>Pending or unavailable payouts are excluded. Entitlements do not confirm bank settlement.</Text>}
      <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        {query.isLoading ? <ActivityIndicator color={palette.primary} style={{ padding: 40 }} /> : query.isError ? (
          <Text style={[styles.emptyText, { color: palette.destructive, padding: 24 }]}>Unable to load billing. Please try again.</Text>
        ) : items.length === 0 ? (
          <View style={styles.empty}>
            <Feather name="file-text" size={30} color={palette.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: palette.foreground }]}>No billing records yet</Text>
            <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>Generated invoices and payouts will appear here.</Text>
          </View>
        ) : items.map((item) => (
          <View key={item.id} style={[styles.row, { borderBottomColor: palette.border }]}>
            <View style={[styles.icon, { backgroundColor: palette.accent }]}><Feather name="file-text" size={17} color={palette.foreground} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: palette.foreground }]}>{item.patientName || item.invoiceNumber || "Consultation invoice"}</Text>
              <Text style={[styles.rowMeta, { color: palette.mutedForeground }]}>{item.createdAt ? new Date(item.createdAt).toLocaleDateString("en-IN") : "—"}{consultationLabel(item) ? ` · ${consultationLabel(item)}` : ""}</Text>
            </View>
            <View style={{ alignItems: "flex-end", gap: 4 }}>
              <Text style={[styles.amount, { color: palette.foreground }]}>{billingAmountText(item, !seeker)}</Text>
              <Text style={[styles.status, { color: item.paymentStatus === "paid" ? palette.success : palette.warning }]}>{seeker ? (item.paymentStatus || "PENDING").toUpperCase() : `CUSTOMER ${(item.paymentStatus || "UNKNOWN").toUpperCase()}`}</Text>
              {seeker && item.patientPricingSnapshot ? <Text style={[styles.rowMeta, { color: palette.mutedForeground }]}>Read-only invoice</Text> : null}
            </View>
          </View>
        ))}
      </View>
      {query.hasNextPage && (
        <Pressable
          onPress={() => void query.fetchNextPage()}
          disabled={query.isFetchingNextPage}
          accessibilityRole="button"
          testID="load-more-billing"
          style={[styles.loadMoreBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
        >
          {query.isFetchingNextPage ? (
            <ActivityIndicator size="small" color={palette.primary} />
          ) : (
            <Text style={[styles.loadMoreText, { color: palette.primary }]}>Load more records</Text>
          )}
        </Pressable>
      )}
    </ScrollView>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon: keyof typeof Feather.glyphMap }) {
  const palette = useColors();
  return (
    <View style={[styles.stat, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <Feather name={icon} size={16} color={palette.mutedForeground} />
      <Text style={[styles.statValue, { color: palette.foreground }]} numberOfLines={1}>{value}</Text>
      <Text style={[styles.statLabel, { color: palette.mutedForeground }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 18 },
  brandRow: { marginBottom: 22 },
  stats: { flexDirection: "row", gap: 8, marginTop: 22 },
  stat: { flex: 1, borderRadius: 14, borderWidth: 1, padding: 11, minWidth: 0 },
  statValue: { fontSize: 16, fontFamily: "Inter_700Bold", marginTop: 9 },
  statLabel: { fontSize: 9, fontFamily: "Inter_500Medium", marginTop: 2 },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold", marginTop: 26, marginBottom: 10 },
  card: { borderWidth: 1, borderRadius: 18, overflow: "hidden" },
  row: { padding: 14, flexDirection: "row", alignItems: "center", gap: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  rowMeta: { fontSize: 10, fontFamily: "Inter_400Regular", marginTop: 3 },
  amount: { fontSize: 13, fontFamily: "Inter_700Bold" },
  status: { fontSize: 9, fontFamily: "Inter_700Bold" },
  empty: { alignItems: "center", paddingVertical: 52, paddingHorizontal: 20, gap: 8 },
  emptyTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  emptyText: { fontSize: 12, textAlign: "center", fontFamily: "Inter_400Regular" },
  loadMoreBtn: { marginTop: 12, height: 42, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  loadMoreText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});