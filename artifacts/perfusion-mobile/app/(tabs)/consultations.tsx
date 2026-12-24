import { Feather } from "@expo/vector-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BookingCard } from "@/components/BookingCard";
import { BrandMark } from "@/components/BrandMark";
import { ScreenHeading } from "@/components/ScreenHeading";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import { Booking } from "@/lib/mobile-models";
import { designTokens } from "@/constants/designTokens";

const STATUS_FILTERS = ["All", "Scheduled", "Ongoing", "Completed", "Missed", "Cancelled", "Rejected", "Expired"];
const PAGE_SIZE = 25;

type PaginatedBookings = {
  items: Booking[];
  nextCursor: string | null;
  hasMore: boolean;
};

export default function ConsultationsScreen() {
  const palette = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const query = useInfiniteQuery<PaginatedBookings>({
    queryKey: ["consultations-paginated", user?.role, user?.id],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const base = user?.role === "provider" ? "/api/provider/bookings" : "/api/bookings";
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (typeof pageParam === "string" && pageParam) params.set("cursor", pageParam);
      const response = await apiFetch(`${base}?${params.toString()}`, { signal });
      if (!response.ok) throw new Error("Unable to load consultations");
      const data = await response.json();
      // Backward-compatible guard in case a server returns an unpaginated array.
      if (Array.isArray(data)) {
        return { items: data as Booking[], nextCursor: null, hasMore: false };
      }
      return data as PaginatedBookings;
    },
    getNextPageParam: (lastPage) => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: !!user?.role,
  });
  const allItems = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const seen = new Set<string>();
    const merged: Booking[] = [];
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
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allItems.filter((item) => {
      const searchable = `${item.patientName || ""} ${item.providerName || ""} ${item.bookingNumber || ""}`.toLowerCase();
      const statusMatch = filter === "All" || item.status.replace("_", " ").toLowerCase().includes(filter.toLowerCase());
      return statusMatch && (term.length < 3 || searchable.includes(term));
    });
  }, [filter, allItems, search]);

  return (
    <View style={[styles.screen, { backgroundColor: palette.background, paddingTop: Platform.OS === "web" ? 67 : insets.top }]}>
      <View style={styles.header}>
        <BrandMark compact />
        <ScreenHeading title="Consultations" subtitle="Search and review the complete clinical history" />
        <View style={[styles.search, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Feather name="search" size={17} color={palette.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search patient, consultant or ID"
            placeholderTextColor={palette.mutedForeground}
            style={[styles.searchInput, { color: palette.foreground }]}
          />
          {!!search && <Pressable onPress={() => setSearch("")}><Feather name="x" size={17} color={palette.mutedForeground} /></Pressable>}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {STATUS_FILTERS.map((item) => (
          <Pressable
            key={item}
            onPress={() => setFilter(item)}
            style={[styles.filter, { backgroundColor: filter === item ? palette.foreground : palette.card, borderColor: filter === item ? palette.foreground : palette.border }]}
          >
            <Text style={[styles.filterText, { color: filter === item ? palette.card : palette.foreground }]}>{item}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: Platform.OS === "web" ? 125 : insets.bottom + 100 }]}>
        {query.isLoading ? (
          <ActivityIndicator color={palette.primary} style={{ marginTop: 50 }} />
        ) : query.isError ? (
          <View style={styles.empty} testID="consultations-error-state">
            <Feather name="alert-circle" size={32} color={palette.destructive} />
            <Text style={[styles.emptyTitle, { color: palette.foreground }]}>Unable to load consultations</Text>
            <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>
              {query.error instanceof Error ? query.error.message : "Check your connection and try again."}
            </Text>
            <Pressable
              onPress={() => void query.refetch()}
              accessibilityRole="button"
              testID="retry-consultations"
              style={[styles.loadMoreBtn, { backgroundColor: palette.card, borderColor: palette.border, paddingHorizontal: 20, marginTop: 8 }]}
            >
              <Text style={[styles.loadMoreText, { color: palette.primary }]}>Try Again</Text>
            </Pressable>
          </View>
        ) : visible.length === 0 ? (
          <View style={styles.empty}>
            <Feather name="search" size={32} color={palette.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: palette.foreground }]}>No consultations found</Text>
            <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>Try a different search or status filter.</Text>
          </View>
        ) : (
          <View style={styles.cards}>
            {visible.map((item) => <BookingCard key={item.id} booking={item} dashboard />)}
            {query.hasNextPage && (
              <Pressable
                onPress={() => void query.fetchNextPage()}
                disabled={query.isFetchingNextPage}
                accessibilityRole="button"
                testID="load-more-consultations"
                style={[styles.loadMoreBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
              >
                {query.isFetchingNextPage ? (
                  <ActivityIndicator size="small" color={palette.primary} />
                ) : (
                  <Text style={[styles.loadMoreText, { color: palette.primary }]}>Load more consultations</Text>
                )}
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 18, paddingTop: 18 },
  search: { height: 46, marginTop: 18, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 13, gap: 9 },
  searchInput: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular" },
  filters: { paddingHorizontal: 18, paddingVertical: 12, gap: 7 },
  filter: { height: 32, paddingHorizontal: 13, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  filterText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  list: { paddingHorizontal: 16, paddingTop: designTokens.spacing.sm },
  cards: { gap: 12 },
  empty: { alignItems: "center", paddingTop: 70, gap: 9 },
  emptyTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  emptyText: { fontSize: 12, fontFamily: "Inter_400Regular" },
  loadMoreBtn: { marginTop: 4, height: 42, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  loadMoreText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});