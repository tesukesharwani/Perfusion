import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenHeading } from "@/components/ScreenHeading";
import { apiFetch } from "@/hooks/useApi";
import { useAuth } from "@/contexts/AuthContext";
import { useColors } from "@/hooks/useColors";

type DeletionStatus = {
  id: string;
  status: string;
  requestedAt: string;
  completedAt?: string | null;
};

async function readError(response: Response) {
  const body = await response.json().catch(() => ({}));
  return typeof body.message === "string" ? body.message : "We could not process this request. Please try again.";
}

export default function AccountDeletionScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const supportedRole = user?.role === "care_seeker" || user?.role === "provider";
  const queryKey = ["account-deletion-status", user?.id];
  const statusQuery = useQuery<DeletionStatus | null>({
    queryKey,
    enabled: !!user?.id && supportedRole,
    queryFn: async () => {
      const response = await apiFetch("/api/account-deletion");
      if (!response.ok) throw new Error(await readError(response));
      const payload = await response.json() as { request: DeletionStatus | null };
      return payload.request;
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  const [email, setEmail] = useState(user?.email || "");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setEmail(user?.email || "");
  }, [user?.id, user?.email]);

  const sendCode = async () => {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const response = await apiFetch("/api/account-deletion/request-code", {
        method: "POST",
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json().catch(() => ({}));
      setCodeSent(true);
      setNotice(typeof result.message === "string" ? result.message : "If eligible, a verification code has been sent to your verified contact.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send the verification code.");
    } finally {
      setBusy(false);
    }
  };

  const submitRequest = async () => {
    setError("");
    setBusy(true);
    try {
      const response = await apiFetch("/api/account-deletion", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), code, confirmed: true }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json() as DeletionStatus;
      queryClient.setQueryData(queryKey, result);
      if (result.status === "completed") {
        await logout();
        router.replace("/login");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit the deletion request.");
    } finally {
      setBusy(false);
    }
  };

  const request = statusQuery.data;
  const bodyText = "Verifying this request immediately deletes your personal login, profile contact details, and linked Sign in with Apple authorization when you have no active consultations. Required clinical Case Files and regulated financial/audit records remain archived privately.";

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: 18, paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 24) }]}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeading title="Account deletion" subtitle="Permanently delete your personal account after email verification." />
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>{bodyText}</Text>
        {statusQuery.isLoading ? (
          <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.mutedForeground }}>Checking request status…</Text></View>
        ) : statusQuery.isError ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.destructive }}>{statusQuery.error instanceof Error ? statusQuery.error.message : "Unable to load request status."}</Text>
            <Pressable onPress={() => void statusQuery.refetch()} accessibilityRole="button"><Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>Try again</Text></Pressable>
          </View>
        ) : !supportedRole ? (
          <Text style={[styles.body, { color: colors.mutedForeground }]}>Self-service deletion is available only for care seeker and provider accounts.</Text>
        ) : request?.status === "pending" ? (
          <View style={[styles.statusBox, { backgroundColor: colors.goldTint, borderColor: colors.border }]} accessibilityRole="summary" testID="status-deletion-pending">
            <Text style={[styles.statusTitle, { color: colors.foreground }]}>Request pending review</Text>
            <Text style={[styles.body, { color: colors.mutedForeground }]}>Your account remains available while the request is reviewed. Submitted {new Date(request.requestedAt).toLocaleDateString()}.</Text>
          </View>
        ) : request?.status === "completed" ? (
          <View style={[styles.statusBox, { backgroundColor: colors.greenTint, borderColor: colors.border }]} accessibilityRole="summary">
            <Text style={[styles.statusTitle, { color: colors.foreground }]}>Request completed</Text>
            <Text style={[styles.body, { color: colors.mutedForeground }]}>Eligible account access and contact information have been removed. Required clinical, financial, and audit records remain protected.</Text>
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <View>
              <Text style={[styles.label, { color: colors.foreground }]}>Account email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
                placeholder="Email on your account"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
                accessibilityLabel="Account email"
                testID="input-deletion-email"
              />
            </View>
            <Pressable
              onPress={() => void sendCode()}
              disabled={busy || !email.trim()}
              style={({ pressed }) => [styles.outlineButton, { borderColor: colors.border, opacity: pressed || busy ? 0.65 : 1 }]}
              accessibilityRole="button"
              testID="button-deletion-send-code"
            >
              <Text style={[styles.buttonText, { color: colors.primary }]}>{busy ? "Sending…" : codeSent ? "Send a new code" : "Send verification code"}</Text>
            </Pressable>
            {!!notice && <Text style={{ color: colors.mutedForeground }} accessibilityRole="text" testID="status-deletion-code">{notice}</Text>}
            {codeSent && (
              <>
                <View>
                  <Text style={[styles.label, { color: colors.foreground }]}>Six-digit verification code</Text>
                  <TextInput
                    value={code}
                    onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    autoComplete="one-time-code"
                    placeholder="000000"
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground, letterSpacing: 3 }]}
                    accessibilityLabel="Six-digit verification code"
                    testID="input-deletion-code"
                  />
                </View>
                <Pressable
                  onPress={() => setConfirmed((value) => !value)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: confirmed }}
                  style={styles.confirmRow}
                  testID="checkbox-deletion-confirm"
                >
                  <View style={[styles.checkbox, { borderColor: confirmed ? colors.primary : colors.border, backgroundColor: confirmed ? colors.primary : colors.card }]}>
                    {confirmed && <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colors.primaryForeground }} />}
                  </View>
                  <Text style={[styles.body, { color: colors.foreground, flex: 1 }]}>I understand that my account and personal sign-in access will be permanently deleted, subject to active consultation checks and statutory record retention.</Text>
                </Pressable>
                <Pressable
                  onPress={() => void submitRequest()}
                  disabled={busy || code.length !== 6 || !confirmed}
                  style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.primaryAction, opacity: pressed || busy || code.length !== 6 || !confirmed ? 0.55 : 1 }]}
                  accessibilityRole="button"
                  testID="button-submit-deletion-request"
                >
                  <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>{busy ? "Deleting account…" : "Delete my account"}</Text>
                </Pressable>
              </>
            )}
            {!!error && <Text style={{ color: colors.destructive }} accessibilityRole="alert" testID="error-deletion-request">{error}</Text>}
          </View>
        )}
      </View>
      <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.backLink}>
        <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>Back to profile</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 18 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 16 },
  body: { fontSize: 14, lineHeight: 21 },
  loading: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  statusBox: { borderWidth: 1, borderRadius: 10, padding: 14, gap: 6 },
  statusTitle: { fontFamily: "Inter_600SemiBold", fontSize: 16 },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 13, marginBottom: 7 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, fontSize: 16 },
  outlineButton: { minHeight: 46, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 9, paddingHorizontal: 12 },
  primaryButton: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 9, paddingHorizontal: 12 },
  buttonText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  confirmRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  checkbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 1 },
  backLink: { alignSelf: "flex-start", paddingVertical: 8 },
});
