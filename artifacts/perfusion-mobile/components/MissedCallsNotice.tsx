import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import {
  getListMissedCallsQueryKey,
  useListMissedCalls,
  useMarkMissedCallRead,
} from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { useAdaptivePollInterval } from "@/hooks/useAdaptivePollInterval";
import { getPushDeviceId } from "@/lib/push-device";
import { loginDiagnostic } from "@/lib/ios-login-diagnostics";

// Use the same authenticated cross-origin settings as the mobile API client.
const request = { credentials: "include" as const, headers: { "X-Mobile-Client": "1" } };

export function useMissedCallInbox(userId: string | undefined, active: boolean) {
  loginDiagnostic("missed.installation.begin");
  const installation = useQuery({
    queryKey: ["mobile-push-device-id"],
    queryFn: getPushDeviceId,
    enabled: !!userId,
    staleTime: Infinity,
  });
  loginDiagnostic("missed.installation.end");
  const params = installation.data ? { installationId: installation.data } : undefined;
  loginDiagnostic("missed.query.begin");
  const pollInterval = useAdaptivePollInterval(15_000, !!userId && !!installation.data && active);
  const queryKey = [...getListMissedCallsQueryKey(params), userId];
  const query = useListMissedCalls(params, {
    request,
    query: {
      queryKey,
      enabled: !!userId && !!installation.data && active,
      refetchInterval: pollInterval,
      staleTime: 0,
    },
  });
  loginDiagnostic("missed.query.end");
  if (query.isError) loginDiagnostic("missed.query.failed");
  return { query, queryKey, installation };
}

export type MissedCallInbox = ReturnType<typeof useMissedCallInbox>;

/** Rows inside the existing Dashboard bell; not a separate modal or inbox. */
export function MissedCallsNotice({ inbox, onOpen }: { inbox: MissedCallInbox; onOpen: () => void }) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [openError, setOpenError] = useState(false);
  const markRead = useMarkMissedCallRead({
    request,
    mutation: { onSuccess: () => queryClient.invalidateQueries({ queryKey: inbox.queryKey }) },
  });
  const openCall = async (id: string, bookingId: string) => {
    setOpenError(false);
    try {
      const result = await markRead.mutateAsync({ id, data: { installationId: inbox.installation.data } });
      if (!result.success) throw new Error("Missed call was not marked as read");
      onOpen();
      router.push(`/case-file/${encodeURIComponent(bookingId)}` as never);
    } catch {
      setOpenError(true);
    }
  };
  if (inbox.installation.isError || inbox.query.isError) {
    return (
      <View style={styles.section} testID="missed-calls-load-error">
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>Unable to load missed calls.</Text>
        <Pressable accessibilityRole="button" onPress={() => {
          void (inbox.installation.isError ? inbox.installation.refetch() : inbox.query.refetch());
        }}><Text style={{ color: colors.primary }}>Try again</Text></Pressable>
      </View>
    );
  }
  if (inbox.installation.isLoading || inbox.query.isLoading) {
    return <View style={styles.section}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.mutedForeground }}>Checking missed calls…</Text></View>;
  }
  const calls = inbox.query.data?.items ?? [];
  if (!calls.length) return null;
  return (
    <View style={styles.section} testID="dashboard-missed-calls">
      <Text style={[styles.title, { color: colors.foreground }]}>Missed Calls</Text>
      {openError && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>Could not open this missed call. Try again.</Text>}
      {calls.map(call => (
        <Pressable
          key={call.id}
          accessibilityRole="link"
          disabled={markRead.isPending}
          onPress={() => void openCall(call.id, call.bookingId)}
          testID={`missed-call-${call.id}`}
          style={[styles.item, { backgroundColor: colors.background, borderColor: colors.border }]}
        >
          <Feather name="phone-missed" size={18} color={colors.primary} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[styles.caller, { color: colors.foreground }]}>{call.callerName} · {call.callType === "voice" ? "Voice call" : "Video call"}</Text>
            <Text style={[styles.detail, { color: colors.mutedForeground }]}>
              {new Date(call.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
              {call.serviceName ? ` · ${call.serviceName}` : ""}
              {!call.readAt ? " · New" : ""}
            </Text>
            <Text style={[styles.detail, { color: colors.primary }]}>Open consultation</Text>
          </View>
          <Feather name="arrow-right" size={17} color={colors.primary} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 9, paddingVertical: 10 },
  title: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  item: { minHeight: 63, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  caller: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  detail: { fontSize: 11, fontFamily: "Inter_400Regular" },
});