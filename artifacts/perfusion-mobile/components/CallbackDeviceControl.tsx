import { Feather } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getListProviderRingingDevicesQueryKey,
  useListProviderRingingDevices,
  useSelectProviderRingingDevice,
} from "@workspace/api-client-react";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { useAuth } from "@/contexts/AuthContext";
import { useColors } from "@/hooks/useColors";
import { useScreenActive } from "@/hooks/useScreenActive";
import { getPushDeviceId } from "@/lib/push-device";
import { designTokens } from "@/constants/designTokens";

export function CallbackDeviceControl({ iconStyle }: { iconStyle: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const { user } = useAuth();
  const active = useScreenActive();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const saving = useRef(false);
  const currentInstallation = useQuery({
    queryKey: ["mobile-push-device-id"],
    queryFn: getPushDeviceId,
    staleTime: Infinity,
  });
  const queryKey = [...getListProviderRingingDevicesQueryKey(), user?.id];
  const devices = useListProviderRingingDevices({
    query: {
      queryKey,
      enabled: user?.role === "provider" && active,
      refetchInterval: open && active ? 15_000 : false,
      staleTime: 0,
    },
  });
  const selection = useSelectProviderRingingDevice({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey }),
    },
  });

  useEffect(() => {
    if (!active) setOpen(false);
  }, [active]);

  const choose = async (installationId: string) => {
    if (saving.current) return;
    saving.current = true;
    try {
      await selection.mutateAsync({ data: { installationId } });
      setOpen(false);
    } catch {
      // The existing selection remains authoritative; show the mutation error.
    } finally {
      saving.current = false;
    }
  };
  const selectedId = devices.data?.selectedInstallationId;
  const missingSelection = selectedId && !devices.data?.devices.some(device => device.installationId === selectedId);
  const errorMessage = selection.error && typeof selection.error === "object" && "data" in selection.error
    ? (selection.error.data as { message?: string } | undefined)?.message
    : null;

  return (
    <>
      <Pressable
        style={({ pressed }) => [iconStyle, { opacity: pressed ? 0.8 : 1 }]}
        onPress={() => { selection.reset(); setOpen(true); void devices.refetch(); }}
        accessibilityRole="button"
        accessibilityLabel="Callback device"
        accessibilityState={{ expanded: open }}
        testID="callback-device-bell"
      >
        <Feather name="bell" size={19} color="#FFFFFF" />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Dismiss callback device menu" />
          <View style={[styles.menu, { backgroundColor: colors.card, borderColor: colors.border }]} testID="callback-device-menu">
            <View style={styles.heading}>
              <Text style={[styles.title, { color: colors.foreground }]}>Callback device</Text>
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close callback device menu" hitSlop={10}>
                <Feather name="x" size={20} color={colors.foreground} />
              </Pressable>
            </View>
            <Text style={[styles.secondary, { color: colors.mutedForeground }]}>Incoming calls ring on the selected device.</Text>
            {devices.isLoading ? <ActivityIndicator color={colors.primary} /> : devices.isError ? (
              <View style={styles.state}>
                <Text accessibilityRole="alert" style={{ color: colors.destructive }}>Could not load registered devices.</Text>
                <Pressable onPress={() => void devices.refetch()} accessibilityRole="button"><Text style={{ color: colors.primary }}>Retry</Text></Pressable>
              </View>
            ) : (
              <>
                {missingSelection && <Text accessibilityRole="alert" style={[styles.secondary, { color: colors.destructive }]}>The selected device is unavailable. Choose another registered device.</Text>}
                {!selectedId && !!devices.data?.devices.length && <Text style={[styles.secondary, { color: colors.mutedForeground }]}>Choose a device to stop ringing on all devices.</Text>}
                <ScrollView style={styles.list}>
                  {devices.data?.devices.map((device, index) => {
                    const selected = device.installationId === selectedId;
                    const label = device.installationId === currentInstallation.data ? "This device" : `${device.platform === "ios" ? "iPhone" : "Android"} device ${index + 1}`;
                    return (
                      <Pressable
                        key={device.installationId}
                        disabled={selection.isPending}
                        onPress={() => void choose(device.installationId)}
                        accessibilityRole="radio"
                        accessibilityLabel={label}
                        accessibilityState={{ checked: selected, disabled: selection.isPending }}
                        testID={`ringing-device-${device.installationId}`}
                        style={[styles.row, { borderColor: colors.border, backgroundColor: selected ? colors.accent : colors.background }]}
                      >
                        <Feather testID={selected ? "selected-ringing-device" : undefined} name={selected ? "check-circle" : "smartphone"} size={18} color={selected ? colors.primary : colors.mutedForeground} />
                        <Text style={[styles.deviceName, { color: colors.foreground }]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                {!devices.data?.devices.length && <Text style={[styles.secondary, { color: colors.mutedForeground }]}>No mobile devices are registered. Sign in on your phone and allow notifications, then refresh.</Text>}
                <Pressable onPress={() => void devices.refetch()} accessibilityRole="button" disabled={devices.isFetching || selection.isPending}>
                  <Text style={{ color: colors.primary }}>{devices.isFetching ? "Refreshing…" : "Refresh devices"}</Text>
                </Pressable>
              </>
            )}
            {selection.isPending && <ActivityIndicator color={colors.primary} />}
            {selection.isError && <Text accessibilityRole="alert" style={[styles.secondary, { color: colors.destructive }]}>{errorMessage || "Could not save the callback device. Refresh and try again."}</Text>}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "center", padding: designTokens.spacing.xl, backgroundColor: "rgba(0,0,0,0.45)" },
  menu: { width: "100%", maxWidth: 380, alignSelf: "center", padding: designTokens.spacing.lg, borderRadius: designTokens.radius.sheet, borderWidth: 1, gap: 14 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 17, fontFamily: "Sora_600SemiBold" },
  secondary: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_400Regular" },
  state: { gap: 12 },
  list: { maxHeight: 260 },
  row: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderRadius: designTokens.radius.small },
  deviceName: { flex: 1, fontSize: 13, fontFamily: "Inter_600SemiBold" },
});