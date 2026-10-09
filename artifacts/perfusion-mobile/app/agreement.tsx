import React, { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useAuth } from "@/contexts/AuthContext";
import { useColors } from "@/hooks/useColors";
import { apiFetch } from "@/hooks/useApi";

interface Agreement {
  version: string;
  content: string;
  fields: {
    partyName: string;
    organizationName: string;
    email: string;
    phone: string;
    roleLabel: string;
  };
}

export default function AgreementScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, acceptAgreement, checkAgreement, logout } = useAuth();
  const [hasScrolled, setHasScrolled] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eligible = user?.role === "provider" && !user.needsProfile && user.approvalStatus === "approved" && user.requiresAgreement;
  const status = useQuery({
    queryKey: ["provider-agreement-status", user?.id],
    queryFn: checkAgreement,
    enabled: !!eligible,
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  const agreement = useQuery<Agreement>({
    queryKey: ["provider-agreement", user?.id],
    enabled: !!eligible && status.data === false,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const response = await apiFetch("/api/agreements/current");
      if (!response.ok) throw new Error("Could not load your agreement. Please try again.");
      return response.json();
    },
    retry: false,
  });

  const sign = async () => {
    if (!agreement.data || !hasScrolled || !accepted || saving) return;
    setSaving(true);
    setError(null);
    try {
      await acceptAgreement(agreement.data.version);
      // Auth state is updated from the successful server response before leaving.
      router.replace("/(tabs)");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not record acceptance. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>Healthcare Partner Platform Services Agreement</Text>
        <Text style={{ color: colors.mutedForeground }}>Please read the full agreement before proceeding.</Text>
      </View>
      {status.isError || agreement.isError ? (
        <View style={styles.loading}>
          <Text style={{ color: colors.foreground }}>{status.error?.message || agreement.error?.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => { void status.refetch(); void agreement.refetch(); }} style={styles.retry}>
            <Text style={{ color: colors.primary }}>Retry</Text>
          </Pressable>
        </View>
      ) : !eligible || !status.isFetchedAfterMount || status.isPending || status.data || agreement.isPending ? (
        <ActivityIndicator style={styles.loading} color={colors.primary} />
      ) : agreement.data ? (
        <>
          <ScrollView
            style={styles.document}
            contentContainerStyle={[styles.documentContent, { backgroundColor: colors.card }]}
            onContentSizeChange={() => { setHasScrolled(false); setAccepted(false); }}
            scrollEventThrottle={100}
            onScroll={({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
              if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 40) setHasScrolled(true);
            }}
          >
            <Text style={[styles.details, { color: colors.foreground }]}>
              {agreement.data.fields.partyName}{"\n"}{agreement.data.fields.email}
              {agreement.data.fields.organizationName ? `\n${agreement.data.fields.organizationName}` : ""}
              {agreement.data.fields.phone ? `\n${agreement.data.fields.phone}` : ""}
              {"\n"}{agreement.data.fields.roleLabel} · {agreement.data.version}
            </Text>
            <Text style={[styles.body, { color: colors.foreground }]}>{agreement.data.content}</Text>
          </ScrollView>
          <View style={styles.footer}>
            {!hasScrolled && <Text style={{ color: colors.mutedForeground }}>Scroll to the bottom to read the full agreement before accepting.</Text>}
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: accepted, disabled: !hasScrolled || saving }}
              disabled={!hasScrolled || saving}
              onPress={() => setAccepted(!accepted)}
              style={[styles.checkboxRow, { opacity: hasScrolled ? 1 : 0.5 }]}
            >
              <Ionicons name={accepted ? "checkbox" : "square-outline"} size={26} color={colors.primary} />
              <Text style={[styles.checkboxText, { color: colors.foreground }]}>
                I, {agreement.data.fields.partyName}, confirm that I have read and understood this Agreement in its entirety, that I am duly authorised to accept this Agreement on behalf of {agreement.data.fields.organizationName || agreement.data.fields.partyName}, and I agree to be fully bound by all its terms with effect from today.
              </Text>
            </Pressable>
            {error && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>{error}</Text>}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !accepted || !hasScrolled || saving }}
              disabled={!accepted || !hasScrolled || saving}
              onPress={() => void sign()}
              style={[styles.button, { backgroundColor: colors.primary, opacity: accepted && hasScrolled && !saving ? 1 : 0.5 }]}
            >
              {saving ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>I ACCEPT — Proceed to Platform</Text>}
            </Pressable>
            <Text style={[styles.legal, { color: colors.mutedForeground }]}>This constitutes a legally binding electronic signature under the IT Act, 2000.</Text>
          </View>
        </>
      ) : null}
      <Pressable accessibilityRole="button" disabled={saving} onPress={() => void logout().then(() => router.replace("/login"))} style={styles.retry}>
        <Text style={{ color: colors.mutedForeground }}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 20, gap: 8, paddingBottom: 16 },
  title: { fontFamily: "Sora_600SemiBold", fontSize: 20, lineHeight: 27 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  document: { flex: 1, marginHorizontal: 16, borderRadius: 16 },
  documentContent: { padding: 18 },
  details: { fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 20, marginBottom: 20 },
  body: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 22 },
  footer: { paddingHorizontal: 20, paddingTop: 14, gap: 12 },
  checkboxRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  checkboxText: { flex: 1, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 17 },
  button: { minHeight: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  buttonText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  legal: { fontSize: 10, lineHeight: 14 },
  retry: { padding: 12, alignItems: "center" },
});
