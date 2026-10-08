import { Feather } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useUpdateOwnProfile } from "@workspace/api-client-react";
import { Redirect, router, Stack } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";

type AccountProfile = {
  id: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  email?: string;
  phone?: string;
  hospitalName?: string;
  hospitalAddress?: string;
  hospitalCity?: string;
};

type FormValues = {
  displayName: string;
  phone: string;
  hospitalName: string;
  hospitalAddress: string;
  hospitalCity: string;
};

type FormField = keyof FormValues;
type FieldErrors = Partial<Record<FormField, string>>;

export default function EditSeekerProfileScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { user, loading: authLoading, refreshUser } = useAuth();
  const account = useQuery<AccountProfile>({
    queryKey: ["seeker-profile-account", user?.id],
    enabled: user?.role === "care_seeker",
    queryFn: async () => {
      const response = await apiFetch("/api/auth/user");
      if (!response.ok) throw new Error("Unable to load account details.");
      return response.json();
    },
  });

  if (authLoading) {
    return (
      <View style={[styles.state, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: "Edit Profile" }} />
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (!user) return <Redirect href="/login" />;
  if (user.role !== "care_seeker") return <Redirect href="/(tabs)" />;

  if (account.isLoading) {
    return (
      <View style={[styles.state, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: "Edit Profile" }} />
        <ActivityIndicator color={colors.primary} />
        <Text style={{ color: colors.mutedForeground }}>Loading account details…</Text>
      </View>
    );
  }
  if (account.error || !account.data) {
    return (
      <View style={[styles.state, { backgroundColor: colors.background, paddingHorizontal: 24 }]}>
        <Stack.Screen options={{ title: "Edit Profile" }} />
        <Text style={{ color: colors.destructive, textAlign: "center" }}>
          {account.error instanceof Error ? account.error.message : "Unable to load account details."}
        </Text>
        <Pressable onPress={() => void account.refetch()} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: "Edit Profile" }} />
      <SeekerProfileForm
        key={account.data.id}
        account={account.data}
        colors={colors}
        insetsBottom={insets.bottom}
        refreshUser={refreshUser}
        queryClient={queryClient}
      />
    </>
  );
}

function SeekerProfileForm({
  account,
  colors,
  insetsBottom,
  refreshUser,
  queryClient,
}: {
  account: AccountProfile;
  colors: ReturnType<typeof useColors>;
  insetsBottom: number;
  refreshUser: () => Promise<void>;
  queryClient: ReturnType<typeof useQueryClient>;
}) {
  const updateOwnProfile = useUpdateOwnProfile();
  const fullName = [account.firstName, account.lastName].filter(Boolean).join(" ");
  const [values, setValues] = useState<FormValues>(() => ({
    displayName: fullName || account.name || "",
    phone: account.phone || "",
    hospitalName: account.hospitalName || "",
    hospitalAddress: account.hospitalAddress || "",
    hospitalCity: account.hospitalCity || "",
  }));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const setField = (field: FormField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setSaveError("");
  };

  const save = async () => {
    const errors: FieldErrors = {};
    if (values.displayName.trim().length < 2) errors.displayName = "Enter your name.";
    if (values.phone.trim() && values.phone.replace(/\D/g, "").length < 7) {
      errors.phone = "Enter a valid contact phone.";
    }
    if (values.hospitalName.trim().length < 2) errors.hospitalName = "Enter your hospital name.";
    if (values.hospitalAddress.trim().length < 5) errors.hospitalAddress = "Enter a complete hospital address.";
    if (values.hospitalCity.trim().length > 255 ||
      values.hospitalCity.normalize("NFKD").replace(/[^a-zA-Z]/g, "").length < 3) {
      errors.hospitalCity = "Enter the city (at least three English letters).";
    }
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      return;
    }

    const names = values.displayName.trim().split(/\s+/);
    const firstName = names.shift() || "";
    const lastName = names.join(" ");
    setSubmitting(true);
    setFieldErrors({});
    setSaveError("");
    try {
      await updateOwnProfile.mutateAsync({
        data: {
          firstName,
          lastName,
          phone: values.phone.trim() || null,
          hospitalName: values.hospitalName.trim(),
          hospitalAddress: values.hospitalAddress.trim(),
          hospitalCity: values.hospitalCity.trim(),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["seeker-profile-account", account.id] }),
        queryClient.invalidateQueries({ queryKey: ["/api/patients/context"] }),
        refreshUser(),
      ]);
      router.back();
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Could not save your account details.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: Platform.OS === "web" ? 12 : 10,
          paddingBottom: Platform.OS === "web" ? 34 : insetsBottom + 28,
        },
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.backButton, { borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Back without saving"
        >
          <Feather name="arrow-left" size={18} color={colors.foreground} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.foreground }]}>Account details</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            Update your name and hospital contact information.
          </Text>
        </View>
      </View>

      <ProfileField
        label="EMAIL"
        value={account.email || ""}
        editable={false}
        helperText="Email is used for sign-in and cannot be changed here."
        colors={colors}
      />
      <ProfileField
        label="NAME"
        value={values.displayName}
        onChangeText={(value) => setField("displayName", value)}
        error={fieldErrors.displayName}
        colors={colors}
        testID="seeker-profile-name"
      />
      <ProfileField
        label="CONTACT PHONE"
        value={values.phone}
        onChangeText={(value) => setField("phone", value)}
        error={fieldErrors.phone}
        keyboardType="phone-pad"
        colors={colors}
        testID="seeker-profile-phone"
      />
      <ProfileField
        label="HOSPITAL NAME"
        value={values.hospitalName}
        onChangeText={(value) => setField("hospitalName", value)}
        error={fieldErrors.hospitalName}
        colors={colors}
        testID="seeker-profile-hospital-name"
      />
      <ProfileField label="CITY *" value={values.hospitalCity}
        onChangeText={(value) => setField("hospitalCity", value)}
        error={fieldErrors.hospitalCity} colors={colors} testID="seeker-profile-hospital-city" />
      <ProfileField
        label="HOSPITAL ADDRESS"
        value={values.hospitalAddress}
        onChangeText={(value) => setField("hospitalAddress", value)}
        error={fieldErrors.hospitalAddress}
        multiline
        colors={colors}
        testID="seeker-profile-hospital-address"
      />

      {saveError ? <Text style={{ color: colors.destructive, fontSize: 13 }}>{saveError}</Text> : null}
      <Pressable
        onPress={() => void save()}
        disabled={submitting}
        style={[styles.saveButton, { backgroundColor: colors.primary, opacity: submitting ? 0.75 : 1 }]}
        accessibilityRole="button"
        testID="save-seeker-profile"
      >
        {submitting
          ? <ActivityIndicator color={colors.primaryForeground} />
          : <Text style={[styles.saveText, { color: colors.primaryForeground }]}>Save Changes</Text>}
      </Pressable>
    </KeyboardAwareScrollViewCompat>
  );
}

function ProfileField({
  label,
  value,
  onChangeText,
  editable = true,
  helperText,
  error,
  keyboardType = "default",
  multiline = false,
  colors,
  testID,
}: {
  label: string;
  value: string;
  onChangeText?: (value: string) => void;
  editable?: boolean;
  helperText?: string;
  error?: string;
  keyboardType?: "default" | "phone-pad";
  multiline?: boolean;
  colors: ReturnType<typeof useColors>;
  testID?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.mutedForeground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        accessibilityState={{ disabled: !editable }}
        placeholder={label}
        placeholderTextColor={colors.mutedForeground}
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === "phone-pad" ? "none" : "words"}
        autoCorrect={false}
        multiline={multiline}
        maxLength={label === "HOSPITAL ADDRESS" ? 500 : label === "HOSPITAL NAME" ? 255 : undefined}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: editable ? colors.foreground : colors.mutedForeground,
            backgroundColor: editable ? colors.card : colors.muted,
            borderColor: error ? colors.destructive : colors.border,
          },
        ]}
        testID={testID}
      />
      {error ? <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text> : null}
      {helperText ? <Text style={[styles.helperText, { color: colors.mutedForeground }]}>{helperText}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, paddingHorizontal: 20, gap: 13 },
  state: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 5 },
  backButton: { width: 38, height: 38, borderWidth: 1, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontFamily: "Sora_600SemiBold" },
  subtitle: { fontSize: 13, marginTop: 3 },
  field: { marginBottom: 2 },
  label: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.3, marginBottom: 6 },
  input: { minHeight: 47, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 15, fontFamily: "Inter_400Regular" },
  multiline: { minHeight: 96, paddingTop: 11, textAlignVertical: "top" },
  helperText: { fontSize: 12, marginTop: 5 },
  errorText: { fontSize: 12, marginTop: 5 },
  saveButton: { minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 2 },
  saveText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});