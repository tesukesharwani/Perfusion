import React, { useEffect, useState } from "react";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import colors from "@/constants/colors";
import {
  iosLoginDiagnosticsEnabled,
  savedLoginDiagnosticStatus,
  shareLoginDiagnosticCapture,
  startLoginDiagnosticCapture,
  getLoginDiagnosticSwitches,
  setLoginDiagnosticSwitch,
  onDiagnosticFatalError,
} from "@/lib/ios-login-diagnostics.ios";
import type { LoginDiagnosticSwitch } from "@/lib/ios-login-diagnostics.types";

const palette = colors.light;

function RecoveryScreen({ onContinue }: { onContinue: () => void }) {
  const [status] = useState(savedLoginDiagnosticStatus);
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState("");
  const [switches, setSwitches] = useState(getLoginDiagnosticSwitches);
  useEffect(() => {
    try { void SplashScreen.hideAsync().catch(() => {}); } catch {}
  }, []);

  const share = async () => {
    setSharing(true);
    try {
      const offered = await shareLoginDiagnosticCapture();
      setMessage(offered ? "Choose Save to Files in the share sheet, then attach that file in our chat." :
        "The saved log could not be shared. Do not start a new capture if you want to keep it.");
    } finally { setSharing(false); }
  };

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.label}>iOS diagnostic build only</Text>
        <Text style={styles.title}>Login troubleshooting</Text>
        {([
          ["keepAliveOnFatal", "Keep app alive on fatal JS error"],
          ["skipCallsInitialize", "Skip calls initialize"],
          ["skipCallsImport", "Skip calls import"],
          ["skipPushPermissionRequest", "Skip push permission request"],
          ["skipInstallationRead", "Skip installation read"],
          ["skipIncomingCallRingtonePlayer", "Skip incoming-call ringtone player"],
          ["skipTabBarBlur", "Skip tab bar blur"],
        ] as const).map(([key, label]) => (
          <View key={key} style={styles.switchRow}>
            <Text style={[styles.body, styles.switchLabel]}>{label}</Text>
            <Switch accessibilityLabel={label} value={switches[key]}
              onValueChange={(value) => setSwitches(setLoginDiagnosticSwitch(key as LoginDiagnosticSwitch, value))} />
          </View>
        ))}
        <Text style={styles.body}>
          After a crash, share the saved log first. Automatic sign-in is paused on this screen so you can retrieve it.
        </Text>
        <Text style={styles.body}>
          {status === "saved" ? "A saved log is available." :
            status === "empty" ? "No saved log yet. Start a capture below, then try signing in once." :
              "Diagnostic storage is unavailable. You can still continue, but a useful log may not be saved."}
        </Text>
        <Pressable accessibilityRole="button" disabled={sharing || status !== "saved"}
          onPress={() => { void share(); }}
          style={[styles.button, (sharing || status !== "saved") && styles.disabled]}>
          <Text style={styles.buttonText}>{sharing ? "Opening share sheet…" : "Share saved log"}</Text>
        </Pressable>
        {!!message && <Text style={styles.body}>{message}</Text>}
        <Text style={styles.body}>
          Start new capture replaces the saved log. The app then opens normally and saves short progress notes automatically.
          Notes contain no passwords, account details or patient information. Recording is best-effort, not a crash fix.
        </Text>
        <Pressable accessibilityRole="button" disabled={sharing}
          onPress={() => { startLoginDiagnosticCapture(); onContinue(); }} style={styles.button}>
          <Text style={styles.buttonText}>Start new capture and open app</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={sharing} onPress={onContinue} style={styles.secondary}>
          <Text style={styles.secondaryText}>Continue without replacing saved log</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

export function IOSLoginDiagnosticGate({ children }: { children: React.ReactNode }) {
  const [running, setRunning] = useState(false);
  useEffect(() => onDiagnosticFatalError(() => setRunning(false)), []);
  if (!iosLoginDiagnosticsEnabled || running) return children;
  return <RecoveryScreen onContinue={() => setRunning(true)} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.background },
  content: { padding: 24, gap: 20, flexGrow: 1, justifyContent: "center" },
  label: { color: palette.primary, fontSize: 14, fontWeight: "600" },
  title: { color: palette.foreground, fontSize: 28, fontWeight: "700" },
  body: { color: palette.foreground, fontSize: 16, lineHeight: 24 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  switchLabel: { flex: 1 },
  button: { backgroundColor: palette.primaryAction, borderRadius: 12, padding: 16 },
  buttonText: { color: palette.primaryForeground, textAlign: "center", fontWeight: "600", fontSize: 16 },
  disabled: { opacity: 0.4 },
  secondary: { padding: 12 },
  secondaryText: { color: palette.primaryAction, textAlign: "center", fontSize: 16 },
});
