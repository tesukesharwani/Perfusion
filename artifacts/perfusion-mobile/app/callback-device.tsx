import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppAlert } from "@/components/AppAlert";
import { CallbackDeviceError } from "@/components/CallbackDeviceError";
import { useAuth } from "@/contexts/AuthContext";
import { useColors } from "@/hooks/useColors";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { getPushDeviceId } from "@/lib/push-device";

export default function CallbackDeviceScreen() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    user,
    callbackDevices, callbackDevicesLoading, callbackDevicesError,
    refreshCallbackDevices, createCallbackDevice, updateCallbackDevice,
    deleteCallbackDevice, logout,
  } = useAuth();
  const currentInstallation = useQuery<string>({
    queryKey: ["mobile-push-device-id"],
    queryFn: getPushDeviceId,
    enabled: user?.role === "care_seeker" && user.approvalStatus === "approved" && !user.needsProfile,
    staleTime: Infinity,
  });
  const [userName, setUserName] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkedCurrentDevice = callbackDevices.find(
    (device) =>
      !!currentInstallation.data &&
      device.installationId === currentInstallation.data &&
      !!device.staffName?.trim(),
  );
  const onboarding = !linkedCurrentDevice;
  // Profile removes only the add UI; editing and required login setup stay available.
  const showDeviceForm = source !== "profile" || !!editingId
    || (onboarding && currentInstallation.isSuccess && !callbackDevicesLoading && !callbackDevicesError);
  const visibleDevices = callbackDevices;
  useFocusEffect(React.useCallback(() => {
    if (user?.role !== "care_seeker") return;
    void refreshCallbackDevices();
    const timer = setInterval(() => void refreshCallbackDevices(), 15_000);
    return () => clearInterval(timer);
  }, [user?.id]));

  const save = async () => {
    setError(null);
    if (!userName.trim() || userName.trim().length > 100) {
      setError("Enter your name (up to 100 characters).");
      return;
    }
    if (!deviceName.trim() || deviceName.trim().length > 100) {
      setError("Enter a device name (up to 100 characters).");
      return;
    }
    if (phoneNumber.replace(/\D/g, "").length < 7) {
      setError("Enter a valid phone number.");
      return;
    }
    setSaving(true);
    try {
      const installationId = currentInstallation.data;
      if (!installationId) {
        throw new Error("This phone could not be identified. Please try again.");
      }
      let saved;
      if (editingId) {
        const editingDevice = callbackDevices.find((device) => device.id === editingId);
        if (onboarding && editingDevice?.installationId && editingDevice.installationId !== installationId) {
          throw new Error("This device is on another phone. Choose it from the directory to move it here.");
        }
        saved = await updateCallbackDevice(editingId, {
          staffName: userName.trim(),
          deviceName: deviceName.trim(),
          phoneNumber: phoneNumber.trim(),
          ...(onboarding && !editingDevice?.installationId ? { installationId } : {}),
        });
      } else {
        saved = await createCallbackDevice({
          staffName: userName.trim(),
          deviceName: deviceName.trim(),
          phoneNumber: phoneNumber.trim(),
          ...(onboarding ? { installationId } : {}),
        });
      }
      if (
        onboarding &&
        (saved.installationId !== installationId || !saved.staffName?.trim())
      ) {
        throw new Error("The device was saved, but it is not linked to this phone. Please try again.");
      }
      setUserName("");
      setDeviceName("");
      setPhoneNumber("");
      setEditingId(null);
      if (onboarding) router.replace("/(tabs)");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const edit = (item: (typeof callbackDevices)[number]) => {
    setEditingId(item.id);
    setUserName(item.staffName || "");
    setDeviceName(item.deviceName);
    setPhoneNumber(item.phoneNumber);
    setError(null);
  };

  const remove = (item: (typeof callbackDevices)[number]) => AppAlert.alert(
    "Remove callback device",
    `Remove ${item.deviceName} from your directory? Existing Case File assignments will keep their saved label.`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          setSaving(true);
          void deleteCallbackDevice(item.id)
            .then(() => {
              if (editingId === item.id) {
                setEditingId(null);
                setUserName("");
                setDeviceName("");
                setPhoneNumber("");
              }
            })
            .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not remove this device."))
            .finally(() => setSaving(false));
        },
      },
    ],
  );

  const linkCurrentInstallation = async (id: string, linked: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await updateCallbackDevice(id, { installationId: linked ? null : await getPushDeviceId() });
      if (onboarding && saved.installationId === currentInstallation.data && saved.staffName?.trim()) {
        router.replace("/(tabs)");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not use this device. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const makeActive = (device: (typeof callbackDevices)[number]) => {
    if (!device.staffName?.trim()) {
      edit(device);
      setError("Add your name before making this device the default.");
      return;
    }
    AppAlert.alert(
      "Change default callback device?",
      `Use ${device.deviceName} as the default for future consultations? Existing consultations will keep their assigned device. You can select another registered device when booking.${!device.installationId ? "\n\nThis entry will be linked to this phone. It cannot replace a registration used by an active consultation. For another physical phone, sign in there and link this entry instead." : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Make default", onPress: () => {
          setSaving(true);
          setError(null);
          void (async () => {
            await updateCallbackDevice(device.id, {
              isActive: true,
              ...(!device.installationId ? { installationId: await getPushDeviceId() } : {}),
            });
          })().catch(cause => setError(cause instanceof Error ? cause.message : "Could not change the active device."))
            .finally(() => setSaving(false));
        } },
      ],
    );
  };

  if (!user) return <Redirect href="/login" />;
  if (user.role !== "care_seeker") return <Redirect href="/(tabs)" />;
  if (user.needsProfile) return <Redirect href="/complete-profile" />;
  if (user.approvalStatus !== "approved") return <Redirect href="/account-status" />;

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[styles.container, {
        paddingTop: Platform.OS === "web" ? 67 + insets.top : insets.top + 20,
        paddingBottom: Platform.OS === "web" ? 34 + insets.bottom : insets.bottom + 24,
      }]}
      keyboardShouldPersistTaps="handled"
    >
      {!onboarding && (
        <View style={[styles.icon, { backgroundColor: `${colors.primary}14` }]}>
          <Feather name="phone-call" size={27} color={colors.primary} />
        </View>
      )}
      <Text style={[styles.title, { color: colors.foreground }]}>
        {onboarding ? "Set up your device" : "Callback devices"}
      </Text>
      {onboarding && (
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          Choose your device below, or add a new one.
        </Text>
      )}

      {!onboarding && (
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {callbackDevices.some(device => device.isActive)
            ? "Active is the default for future consultations only. Existing consultations keep their assigned device. You can choose another device when booking."
            : "Choose an active device as the default for future consultations. Existing consultations keep their assigned device."}
        </Text>
      )}
      {currentInstallation.isLoading ? (
        <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.mutedForeground }}>Checking this phone…</Text></View>
      ) : null}
      {currentInstallation.isError && (
        <View style={[styles.notice, { borderColor: colors.destructive }]}>
          <Text style={{ color: colors.destructive }}>Could not identify this phone. Please try again.</Text>
          <Pressable onPress={() => void currentInstallation.refetch()} testID="retry-installation-id">
            <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>Try again</Text>
          </Pressable>
        </View>
      )}

      {callbackDevicesLoading ? (
        <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.mutedForeground }}>Loading your device directory…</Text></View>
      ) : null}
      {!!callbackDevicesError && (
        <View style={[styles.notice, { borderColor: colors.destructive }]}>
          <Text style={{ color: colors.destructive }}>{callbackDevicesError}</Text>
          <Pressable onPress={() => void refreshCallbackDevices()} testID="retry-callback-devices">
            <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>Try again</Text>
          </Pressable>
        </View>
      )}

      {onboarding && visibleDevices.length > 0 && (
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Choose an existing device</Text>
      )}
      {visibleDevices.map((device) => {
        const linked = !!device.installationId && device.installationId === currentInstallation.data;
        return (
          <View key={device.id} testID={`callback-device-card-${device.id}`} style={[styles.deviceCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.deviceInfo}>
              {!!device.staffName && <Text style={[styles.deviceMeta, { color: colors.mutedForeground }]}>{device.staffName}</Text>}
              <Text style={[styles.deviceName, { color: colors.foreground }]}>{device.deviceName}</Text>
              <Text style={[styles.deviceMeta, { color: colors.mutedForeground }]}>{device.phoneNumber}</Text>
              {device.isActive && <Text style={[styles.deviceMeta, { color: colors.success }]}>Default for future bookings</Text>}
              {(!onboarding || !!device.installationId) && (
                <Text style={[styles.deviceMeta, { color: linked ? colors.success : colors.mutedForeground }]}>
                  {linked ? "This phone" : device.installationId ? "On another phone" : "Not linked to a phone"}
                </Text>
              )}
            </View>
            {onboarding ? (
              <Pressable
                disabled={saving || !currentInstallation.data}
                onPress={() => {
                    if (!device.staffName?.trim()) { edit(device); return; }
                  if (device.installationId && !linked) {
                    AppAlert.alert(
                      "Use this device on this phone?",
                      "This will unlink it from the other phone. Existing consultation assignments will stay with this device.",
                      [
                        { text: "Cancel", style: "cancel" },
                        { text: "Use this device", onPress: () => void linkCurrentInstallation(device.id, false) },
                      ],
                    );
                  } else {
                    void linkCurrentInstallation(device.id, false);
                  }
                }}
                style={[styles.useDeviceButton, { borderColor: colors.primary }]}
                accessibilityLabel={`Use ${device.staffName || "this user"}'s ${device.deviceName} on this phone`}
                testID={`use-callback-device-${device.id}`}
              >
                <Text style={[styles.useDeviceText, { color: colors.primary }]}>Use this</Text>
              </Pressable>
            ) : null}
              <View style={{ alignItems: "flex-end", gap: 10 }}>
              <View style={styles.actions}>
                <Pressable disabled={saving} onPress={() => edit(device)} accessibilityLabel={`Edit ${device.deviceName}`} testID={`edit-callback-device-${device.id}`} hitSlop={8}>
                  <Feather name="edit-2" size={17} color={colors.primary} />
                </Pressable>
                <Pressable
                  disabled={saving || !currentInstallation.data}
                  onPress={() => {
                    if (!linked && device.installationId) {
                      AppAlert.alert(
                        "Move registration to this phone?",
                        "This stops the other phone from using this registration. Existing consultation assignments will stay with this device.",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Move registration", onPress: () => void linkCurrentInstallation(device.id, false) },
                        ],
                      );
                    } else {
                      void linkCurrentInstallation(device.id, linked);
                    }
                  }}
                  accessibilityLabel={linked ? "Unlink this phone" : "Link this phone"}
                  testID={`link-callback-device-${device.id}`}
                  hitSlop={8}
                >
                  <Feather name={linked ? "smartphone" : "link"} size={17} color={linked ? colors.success : colors.primary} />
                </Pressable>
                <Pressable disabled={saving} onPress={() => remove(device)} accessibilityLabel={`Remove ${device.deviceName}`} testID={`remove-callback-device-${device.id}`} hitSlop={8}>
                  <Feather name="trash-2" size={17} color={colors.destructive} />
                </Pressable>
              </View>
              {!onboarding && <Pressable
                accessibilityRole="button"
                disabled={saving || callbackDevicesLoading || !!callbackDevicesError || device.isActive}
                testID={`activate-callback-device-${device.id}`}
                onPress={() => makeActive(device)}
              >
                <Text style={[styles.useDeviceText, { color: device.isActive ? colors.success : colors.primary }]}>
                  {device.isActive ? "Default" : device.installationId ? "Make default" : "Link & make default"}
                </Text>
              </Pressable>}
              </View>
          </View>
        );
      })}

      {showDeviceForm && (
      <>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
        {editingId ? "Edit device" : onboarding && visibleDevices.length > 0 ? "Or add a new device" : onboarding ? "Add your device" : "Add another device"}
      </Text>
      {!onboarding && !editingId && (
        <Text style={[styles.deviceMeta, { color: colors.mutedForeground }]}>
          Add another phone's directory entry here, then sign in on that phone to link it. To change this phone's details, use Edit.
        </Text>
      )}
      <Text style={[styles.label, { color: colors.foreground }]}>Your name</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
        placeholder="Your full name"
        placeholderTextColor={colors.mutedForeground}
        value={userName}
        onChangeText={setUserName}
        maxLength={100}
        autoComplete="name"
        testID="callback-staff-name"
      />
      <Text style={[styles.label, { color: colors.foreground }]}>Your device name</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
        placeholder="e.g. My mobile"
        placeholderTextColor={colors.mutedForeground}
        value={deviceName}
        onChangeText={setDeviceName}
        maxLength={100}
        testID="callback-device-name"
      />
      <Text style={[styles.label, { color: colors.foreground }]}>Your number</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
        placeholder="+91 98765 43210"
        placeholderTextColor={colors.mutedForeground}
        value={phoneNumber}
        onChangeText={setPhoneNumber}
        keyboardType="phone-pad"
        autoComplete="tel"
        maxLength={25}
        testID="callback-phone-number"
      />
      {!!error && <CallbackDeviceError message={error} color={colors.destructive} />}
      <Pressable
        onPress={() => void save()}
        disabled={saving || callbackDevicesLoading || !!callbackDevicesError || !currentInstallation.data}
        style={[styles.button, { backgroundColor: colors.primary, opacity: saving || callbackDevicesLoading || !!callbackDevicesError || !currentInstallation.data ? 0.6 : 1 }]}
        testID="save-callback-device"
      >
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{editingId ? "Save changes" : onboarding ? "Save and continue" : "Add device"}</Text>}
      </Pressable>
      {editingId && (
        <Pressable onPress={() => { setEditingId(null); setUserName(""); setDeviceName(""); setPhoneNumber(""); setError(null); }} style={styles.cancel}>
          <Text style={{ color: colors.mutedForeground }}>Cancel editing</Text>
        </Pressable>
      )}
      </>
      )}
      {!showDeviceForm && !!error && <CallbackDeviceError message={error} color={colors.destructive} />}
      {onboarding && (
        <Pressable onPress={() => void logout()} style={styles.cancel} testID="callback-device-sign-out">
          <Text style={{ color: colors.mutedForeground }}>Sign out</Text>
        </Pressable>
      )}
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 24, gap: 12, flexGrow: 1 },
  icon: { width: 64, height: 64, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 25, fontFamily: "Sora_700Bold", marginTop: 8 },
  description: { fontSize: 15, lineHeight: 23, fontFamily: "Inter_400Regular", marginBottom: 8 },
  loading: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  notice: { padding: 14, borderWidth: 1, borderRadius: 10, gap: 10 },
  deviceCard: { borderWidth: 1, borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", gap: 14 },
  deviceInfo: { flex: 1, gap: 4 },
  deviceName: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  deviceMeta: { fontFamily: "Inter_400Regular", fontSize: 12 },
  actions: { flexDirection: "row", alignItems: "center", gap: 15 },
  useDeviceButton: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  useDeviceText: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  sectionTitle: { fontSize: 17, fontFamily: "Sora_600SemiBold", marginTop: 12 },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold", marginTop: 4 },
  input: { height: 50, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  button: { marginTop: 12, height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  buttonText: { color: "#fff", fontSize: 16, fontFamily: "Sora_600SemiBold" },
  cancel: { alignItems: "center", padding: 12 },
});