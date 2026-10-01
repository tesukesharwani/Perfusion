import { useEffect, useState } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getListMissedCallsQueryKey,
  useListMissedCalls,
  useMarkMissedCallRead,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";

type Props = {
  userId: string;
  installationId?: string;
};

function formatMissedCallTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
}

export function MissedCallsNotice({ userId, installationId }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const params = installationId ? { installationId } : undefined;
  const queryKey = [...getListMissedCallsQueryKey(params), userId];
  const { data, isLoading, isError, refetch } = useListMissedCalls(params, {
    query: {
      queryKey,
      enabled: !!userId,
      refetchInterval: 15000,
      staleTime: 0,
    },
  });
  const markRead = useMarkMissedCallRead({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey }),
    },
  });
  const calls = data?.items ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetch();
    });
    return () => subscription.remove();
  }, [refetch]);

  const openCall = (id: string, bookingId: string) => {
    markRead.mutate({ id, data: installationId ? { installationId } : {} });
    router.push(`/case-file/${encodeURIComponent(bookingId)}` as never);
  };

  return (
    <View pointerEvents="box-none" style={[styles.anchor, { top: insets.top + 6 }]}>
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Missed calls${unreadCount ? `, ${unreadCount} unread` : ""}`}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.header}
          testID="toggle-missed-calls"
        >
          <Ionicons name="call-outline" size={18} color={colors.primary} />
          <Text style={[styles.title, { color: colors.foreground }]}>Missed calls</Text>
          {unreadCount > 0 && (
            <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
              <Text style={[styles.badgeText, { color: colors.destructiveForeground }]}>
                {unreadCount > 9 ? "9+" : unreadCount}
              </Text>
            </View>
          )}
          <Ionicons
            name={expanded ? "chevron-up" : "chevron-down"}
            size={17}
            color={colors.mutedForeground}
          />
        </Pressable>
        {markRead.isError && (
          <Text accessibilityRole="alert" style={[styles.readError, { color: colors.destructive }]}>
            Could not mark this missed call as read.
          </Text>
        )}
        {expanded && (
          <View style={[styles.history, { borderTopColor: colors.border }]}>
            {isLoading ? (
              <Text style={[styles.secondary, { color: colors.mutedForeground }]}>Loading missed calls…</Text>
            ) : isError ? (
              <Text accessibilityRole="alert" style={[styles.secondary, { color: colors.destructive }]}>
                Could not load missed calls. Try again shortly.
              </Text>
            ) : calls.length ? calls.slice(0, 8).map((call) => (
              <Pressable
                key={call.id}
                accessibilityRole="link"
                onPress={() => openCall(call.id, call.bookingId)}
                style={[styles.callItem, { borderBottomColor: colors.border }]}
                testID={`missed-call-${call.id}`}
              >
                <Text style={[styles.caller, { color: colors.foreground }]}>
                  {call.callerName} · {call.callType === "voice" ? "Voice call" : "Video call"}
                </Text>
                <Text style={[styles.secondary, { color: colors.mutedForeground }]}>
                  {formatMissedCallTime(call.createdAt)}
                  {call.serviceName ? ` · ${call.serviceName}` : ""}
                </Text>
                <Text style={[styles.link, { color: colors.primary }]}>Open consultation</Text>
              </Pressable>
            )) : (
              <Text style={[styles.secondary, { color: colors.mutedForeground }]}>
                {data ? "No missed calls." : "Missed-call history is unavailable."}
              </Text>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: "absolute",
    right: 12,
    zIndex: 10,
    width: "78%",
    maxWidth: 340,
    alignItems: "flex-end",
  },
  panel: {
    width: "100%",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  header: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  title: { flex: 1, fontSize: 13, fontWeight: "600" },
  readError: { fontSize: 11, paddingHorizontal: 12, paddingBottom: 8 },
  badge: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 10, fontWeight: "700" },
  history: {
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: 300,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  callItem: {
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  caller: { fontSize: 13, fontWeight: "600" },
  secondary: { fontSize: 11, lineHeight: 16, marginTop: 3 },
  link: { fontSize: 12, fontWeight: "600", marginTop: 5 },
});