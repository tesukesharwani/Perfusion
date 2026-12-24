import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { File as ExpoFile } from "expo-file-system";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { type RegistrationInput, useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/hooks/useApi";
import { useColors } from "@/hooks/useColors";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { AppleSignInButton } from "@/components/AppleSignInButton";

type RegistrationRole = RegistrationInput["role"];
type ProviderType = NonNullable<RegistrationInput["providerType"]>;

const PROVIDER_TYPES: Array<{ value: ProviderType; label: string }> = [
  { value: "lab", label: "Diagnostic Lab" },
  { value: "consultant", label: "Specialist / Consultant" },
  { value: "hospital", label: "Hospital / Critical Care" },
  { value: "transport", label: "Transport / Ambulance" },
];

const MAX_REGISTRATION_DOCUMENT_BYTES = 5 * 1024 * 1024;
const REGISTRATION_DOCUMENT_MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

function registrationDocumentMimeType(asset: DocumentPicker.DocumentPickerAsset): string {
  const extension = asset.name.toLowerCase().split(".").pop() || "";
  const mimeType = REGISTRATION_DOCUMENT_MIME_TYPES[extension];
  if (!mimeType) {
    throw new Error("Choose a PDF, JPEG, or PNG registration document.");
  }
  return mimeType;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Could not read the selected registration document."));
        return;
      }
      const comma = reader.result.indexOf(",");
      resolve(comma >= 0 ? reader.result.slice(comma + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error("Could not read the selected registration document."));
    reader.readAsDataURL(blob);
  });
}

async function uploadRegistrationDocument(
  asset: DocumentPicker.DocumentPickerAsset,
): Promise<string> {
  const mimeType = registrationDocumentMimeType(asset);
  const base64 = Platform.OS === "web" && asset.file
    ? await blobToBase64(asset.file)
    : await new ExpoFile(asset.uri).base64();
  const response = await apiFetch("/api/upload/registration-document", {
    method: "POST",
    body: JSON.stringify({ base64, filename: asset.name, mimeType }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    message?: string;
    url?: unknown;
  };
  if (!response.ok || typeof body.url !== "string") {
    throw new Error(body.message || "The registration document could not be saved.");
  }
  return body.url;
}

export default function RegisterScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { register, loginWithApple } = useAuth();
  const authBusy = useRef(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [role, setRole] = useState<RegistrationRole>("care_seeker");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [hospitalName, setHospitalName] = useState("");
  const [hospitalAddress, setHospitalAddress] = useState("");
  const [hospitalCity, setHospitalCity] = useState("");
  const [hospitalRegistrationNo, setHospitalRegistrationNo] = useState("");
  const [hospitalRegisteredOrg, setHospitalRegisteredOrg] = useState("");
  const [providerType, setProviderType] = useState<ProviderType>();
  const [location, setLocation] = useState("");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [description, setDescription] = useState("");
  const [registrationDocument, setRegistrationDocument] =
    useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploadingDocument, setUploadingDocument] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseRegistrationDocument = async () => {
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      registrationDocumentMimeType(asset);
      if (
        asset.size !== undefined &&
        asset.size > MAX_REGISTRATION_DOCUMENT_BYTES
      ) {
        throw new Error("Registration documents must be 5 MB or smaller.");
      }
      setRegistrationDocument(asset);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select the document.");
    }
  };

  const handleRegister = async () => {
    if (authBusy.current) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!firstName.trim()) {
      setError("First name is required.");
      return;
    }
    if (!lastName.trim()) {
      setError("Last name is required.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (confirmPassword.length < 6) {
      setError("Confirm password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (hospitalName.trim().length < 2) {
      setError("Hospital or organization name must be at least 2 characters.");
      return;
    }
    if (hospitalAddress.trim().length < 5) {
      setError("Hospital or business address must be at least 5 characters.");
      return;
    }
    if (role === "care_seeker" && (hospitalCity.trim().length > 255 ||
      hospitalCity.normalize("NFKD").replace(/[^a-zA-Z]/g, "").length < 3)) {
      setError("Enter the hospital city (at least three English letters).");
      return;
    }
    if (!hospitalRegistrationNo.trim()) {
      setError("Registration number is required.");
      return;
    }
    if (hospitalRegisteredOrg.trim().length < 2) {
      setError("Registered organization must be at least 2 characters.");
      return;
    }
    let normalizedPhone: string | undefined;
    if (role === "provider") {
      if (!providerType) {
        setError("Please select a provider type.");
        return;
      }
      const trimmedPhone = phoneDigits.trim();
      const cleanedDigits = trimmedPhone.replace(/\D/g, "");
      if (cleanedDigits.length < 7 || cleanedDigits.length > 15) {
        setError("Enter a valid provider phone number (7–15 digits, with country code if outside India).");
        return;
      }
      normalizedPhone = trimmedPhone.startsWith("+")
        ? `+${cleanedDigits}`
        : cleanedDigits.length === 10 && /^[6-9]/.test(cleanedDigits)
          ? `+91${cleanedDigits}`
          : `+${cleanedDigits}`;
      if (location.trim().length < 2) {
        setError("City or location must be at least 2 characters.");
        return;
      }
    }

    authBusy.current = true;
    setLoading(true);
    setError(null);
    try {
      let registrationDocumentUrl: string | undefined;
      if (registrationDocument) {
        setUploadingDocument(true);
        registrationDocumentUrl = await uploadRegistrationDocument(registrationDocument);
        setUploadingDocument(false);
      }
      await register({
        role,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: normalizedEmail,
        password,
        hospitalName: hospitalName.trim(),
        hospitalAddress: hospitalAddress.trim(),
        hospitalCity: role === "care_seeker" ? hospitalCity.trim() : undefined,
        hospitalRegistrationNo: hospitalRegistrationNo.trim(),
        hospitalRegisteredOrg: hospitalRegisteredOrg.trim(),
        registrationDocumentUrl,
        phone: role === "provider" ? normalizedPhone : undefined,
        providerType: role === "provider" ? providerType : undefined,
        description: role === "provider" ? description.trim() || undefined : undefined,
        location: role === "provider" ? location.trim() : undefined,
      });
      router.replace("/verify-email");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Registration failed.");
    } finally {
      authBusy.current = false;
      setLoading(false);
      setUploadingDocument(false);
    }
  };

  const handleAppleLogin = async () => {
    if (authBusy.current) return;
    authBusy.current = true;
    setAppleLoading(true);
    setError(null);
    try {
      const account = await loginWithApple(role);
      if (!account) return;
      router.replace(account.needsProfile ? "/complete-profile"
        : account.approvalStatus === "pending" || account.approvalStatus === "rejected"
          ? "/account-status" : "/(tabs)");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Apple sign-in could not be completed.");
    } finally {
      authBusy.current = false;
      setAppleLoading(false);
    }
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: Platform.OS === "web" ? 67 + insets.top : insets.top + 32,
          paddingBottom: Platform.OS === "web" ? 34 + insets.bottom : insets.bottom + 24,
        },
      ]}
      keyboardShouldPersistTaps="handled"
    >
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={20} color={colors.foreground} />
          <Text style={[styles.backText, { color: colors.foreground }]}>Back to sign in</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Create account</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Create a seeker or care provider account.
        </Text>

        <View style={styles.fields}>
          <Text style={[styles.label, { color: colors.foreground }]}>I am a</Text>
          <View style={styles.roleRow}>
            <RoleChoice
              label="Seeker"
              description="I need healthcare services"
              icon="business-outline"
              selected={role === "care_seeker"}
              onPress={() => setRole("care_seeker")}
              colors={colors}
              testID="role-care-seeker"
            />
            <RoleChoice
              label="Care Provider"
              description="I provide healthcare services"
              icon="medkit-outline"
              selected={role === "provider"}
              onPress={() => setRole("provider")}
              colors={colors}
              testID="role-provider"
            />
          </View>
        </View>

        <AppleSignInButton disabled={loading || appleLoading} onPress={handleAppleLogin} />
        {error && (
          <View style={[styles.errorBox, { backgroundColor: `${colors.destructive}12`, borderColor: `${colors.destructive}30` }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
          </View>
        )}

        <View style={styles.fields}>
          <Field label="First Name" value={firstName} onChangeText={setFirstName} placeholder="First name" autoCapitalize="words" colors={colors} testID="input-first-name" />
          <Field label="Last Name" value={lastName} onChangeText={setLastName} placeholder="Last name" autoCapitalize="words" colors={colors} testID="input-last-name" />
          <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@email.com" keyboardType="email-address" autoCapitalize="none" colors={colors} testID="input-email" />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 6 characters"
            secureTextEntry
            visible={showPassword}
            onToggleVisibility={() => setShowPassword((value) => !value)}
            colors={colors}
            testID="input-password"
            visibilityTestID="toggle-password-visibility"
          />
          <Field
            label="Confirm Password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Confirm password"
            secureTextEntry
            visible={showConfirmPassword}
            onToggleVisibility={() => setShowConfirmPassword((value) => !value)}
            colors={colors}
            testID="input-confirm-password"
            visibilityTestID="toggle-confirm-password-visibility"
          />
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            {role === "provider" ? "Organisation Details" : "Hospital Details"}
          </Text>
          <Field
            label={role === "provider" ? "Business / Organisation Name" : "Hospital / Organisation Name"}
            value={hospitalName}
            onChangeText={setHospitalName}
            placeholder={role === "provider" ? "Business or organisation name" : "Hospital or organisation name"}
            autoCapitalize="words"
            colors={colors}
            testID="input-organization-name"
          />
          {role === "provider" && (
            <>
              <View>
                <Text style={[styles.label, { color: colors.foreground }]}>Provider Type</Text>
                <View style={styles.providerTypes}>
                  {PROVIDER_TYPES.map((item) => {
                    const selected = providerType === item.value;
                    return (
                      <Pressable
                        key={item.value}
                        onPress={() => setProviderType(item.value)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        style={[
                          styles.providerType,
                          {
                            borderColor: selected ? colors.primary : colors.border,
                            backgroundColor: selected ? `${colors.primary}12` : colors.card,
                          },
                        ]}
                        testID={`provider-type-${item.value}`}
                      >
                        <Text style={[styles.providerTypeText, { color: selected ? colors.primary : colors.foreground }]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <PhoneField
                value={phoneDigits}
                onChangeText={(value) => {
                  const hasPlus = value.trimStart().startsWith("+");
                  const digits = value.replace(/\D/g, "").slice(0, 15);
                  setPhoneDigits(hasPlus ? `+${digits}` : digits);
                }}
                colors={colors}
              />
              <Field
                label="City / Location"
                value={location}
                onChangeText={setLocation}
                placeholder="City or location"
                autoCapitalize="words"
                colors={colors}
                testID="input-provider-location"
              />
              <Field
                label="Description (optional)"
                value={description}
                onChangeText={setDescription}
                placeholder="Brief description of your services"
                multiline
                colors={colors}
                testID="input-provider-description"
              />
            </>
          )}
          {role === "care_seeker" && (
            <Field label="City *" value={hospitalCity} onChangeText={setHospitalCity}
              placeholder="Hospital city" autoCapitalize="words" colors={colors} testID="input-hospital-city" />
          )}
          <Field
            label={role === "provider" ? "Business Address" : "Hospital Address"}
            value={hospitalAddress}
            onChangeText={setHospitalAddress}
            placeholder="Full address including city, state, and postal code"
            multiline
            autoCapitalize="sentences"
            colors={colors}
            testID="input-organization-address"
          />
          <Field
            label="Registration Number"
            value={hospitalRegistrationNo}
            onChangeText={setHospitalRegistrationNo}
            placeholder="Registration number"
            autoCapitalize="characters"
            colors={colors}
            testID="input-registration-number"
          />
          <Field
            label="Registered With"
            value={hospitalRegisteredOrg}
            onChangeText={setHospitalRegisteredOrg}
            placeholder="e.g. MCI, NABL, NMC"
            autoCapitalize="words"
            colors={colors}
            testID="input-registered-with"
          />
          <View>
            <Text style={[styles.label, { color: colors.foreground }]}>
              Registration Document <Text style={{ color: colors.mutedForeground }}>(optional)</Text>
            </Text>
            <View style={[styles.documentBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name="document-attach-outline" size={20} color={colors.primary} />
              <View style={styles.documentDetails}>
                <Text numberOfLines={1} style={[styles.documentName, { color: colors.foreground }]}>
                  {registrationDocument?.name || "Upload registration certificate"}
                </Text>
                <Text style={[styles.helperText, { color: colors.mutedForeground }]}>
                  {registrationDocument?.size
                    ? `${(registrationDocument.size / 1024).toFixed(0)} KB`
                    : "PDF, JPEG, or PNG · maximum 5 MB"}
                </Text>
              </View>
              {registrationDocument ? (
                <Pressable
                  onPress={() => setRegistrationDocument(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Remove registration document"
                  disabled={loading}
                  testID="remove-registration-document"
                >
                  <Ionicons name="close-circle-outline" size={22} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>
            <Pressable
              onPress={() => void chooseRegistrationDocument()}
              disabled={loading}
              style={[styles.documentButton, { borderColor: colors.border }]}
              accessibilityRole="button"
              testID="choose-registration-document"
            >
              <Ionicons name="folder-open-outline" size={18} color={colors.primary} />
              <Text style={[styles.documentButtonText, { color: colors.primary }]}>
                {registrationDocument ? "Choose a different file" : "Choose a file"}
              </Text>
            </Pressable>
          </View>
        </View>

        <Pressable onPress={handleRegister} disabled={loading || appleLoading} style={[styles.primaryButton, { backgroundColor: loading ? `${colors.primary}80` : colors.primary }]}>
          {loading ? (
            <>
              <ActivityIndicator color="#fff" />
              <Text style={styles.primaryButtonText}>
                {uploadingDocument ? "Uploading document…" : "Creating account…"}
              </Text>
            </>
          ) : (
            <Text style={styles.primaryButtonText}>Create account</Text>
          )}
        </Pressable>
    </KeyboardAwareScrollViewCompat>
  );
}

function RoleChoice({
  label,
  description,
  icon,
  selected,
  onPress,
  colors,
  testID,
}: {
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  selected: boolean;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={[
        styles.roleChoice,
        {
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected ? `${colors.primary}10` : colors.card,
        },
      ]}
      testID={testID}
    >
      <Ionicons
        name={icon}
        size={21}
        color={selected ? colors.primary : colors.mutedForeground}
      />
      <Text style={[styles.roleTitle, { color: selected ? colors.primary : colors.foreground }]}>
        {label}
      </Text>
      <Text style={[styles.roleDescription, { color: colors.mutedForeground }]}>
        {description}
      </Text>
    </Pressable>
  );
}

function PhoneField({
  value,
  onChangeText,
  colors,
}: {
  value: string;
  onChangeText: (value: string) => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View>
      <Text style={[styles.label, { color: colors.foreground }]}>Phone Number</Text>
      <View style={[styles.phoneInput, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <TextInput
          style={[styles.phoneTextInput, { color: colors.foreground }]}
          value={value}
          onChangeText={onChangeText}
          placeholder="+15551234567 or 10-digit number"
          placeholderTextColor={colors.mutedForeground}
          keyboardType="phone-pad"
          maxLength={16}
          autoComplete="tel"
          testID="input-provider-phone"
        />
      </View>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  secureTextEntry,
  visible = false,
  onToggleVisibility,
  visibilityTestID,
  multiline = false,
  autoCapitalize = "sentences",
  testID,
  colors,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: TextInputProps["keyboardType"];
  secureTextEntry?: boolean;
  visible?: boolean;
  onToggleVisibility?: () => void;
  visibilityTestID?: string;
  multiline?: boolean;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  testID?: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View style={[styles.inputContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <TextInput
          style={[
            styles.input,
            multiline && styles.multilineInput,
            onToggleVisibility && styles.passwordInput,
            { color: colors.foreground },
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          keyboardType={keyboardType}
          multiline={multiline}
          secureTextEntry={secureTextEntry && !visible}
          textContentType={secureTextEntry ? "newPassword" : undefined}
          testID={testID}
        />
        {onToggleVisibility ? (
          <Pressable
            onPress={onToggleVisibility}
            style={styles.visibilityButton}
            accessibilityRole="button"
            accessibilityLabel={visible ? "Hide password" : "Show password"}
            testID={visibilityTestID}
          >
            <Ionicons
              name={visible ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={colors.mutedForeground}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, paddingHorizontal: 24, gap: 18 },
  backButton: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 14 },
  backText: { fontSize: 14, fontFamily: "Inter_500Medium" },
  title: { fontSize: 26, fontFamily: "Sora_700Bold" },
  subtitle: { fontSize: 15, fontFamily: "Inter_400Regular", marginTop: -8 },
  fields: { gap: 14 },
  section: { gap: 14 },
  sectionTitle: { fontSize: 16, fontFamily: "Sora_600SemiBold" },
  roleRow: { flexDirection: "row", gap: 10 },
  roleChoice: { flex: 1, minHeight: 100, borderWidth: 1.5, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, paddingVertical: 10, gap: 4 },
  roleTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  roleDescription: { fontSize: 10, lineHeight: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  label: { fontSize: 14, fontFamily: "Inter_500Medium", marginBottom: 6 },
  inputContainer: { minHeight: 48, borderWidth: 1, borderRadius: 10, flexDirection: "row", alignItems: "center" },
  input: { flex: 1, minHeight: 46, paddingHorizontal: 12, fontSize: 15, fontFamily: "Inter_400Regular" },
  passwordInput: { paddingRight: 46 },
  multilineInput: { minHeight: 96, paddingTop: 12, textAlignVertical: "top" },
  visibilityButton: { width: 44, height: 46, alignItems: "center", justifyContent: "center", marginLeft: -44 },
  providerTypes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  providerType: { minHeight: 38, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  providerTypeText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  phoneInput: { minHeight: 48, borderWidth: 1, borderRadius: 10, flexDirection: "row", alignItems: "center" },
  phonePrefix: { fontSize: 15, fontFamily: "Inter_600SemiBold", paddingHorizontal: 12, paddingVertical: 13, borderRightWidth: 1 },
  phoneTextInput: { flex: 1, minHeight: 46, paddingHorizontal: 12, fontSize: 15, fontFamily: "Inter_400Regular" },
  documentBox: { minHeight: 62, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  documentDetails: { flex: 1, minWidth: 0 },
  documentName: { fontSize: 13, fontFamily: "Inter_500Medium" },
  helperText: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 3 },
  documentButton: { minHeight: 40, borderWidth: 1, borderRadius: 10, marginTop: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  documentButtonText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  primaryButton: { minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10, marginTop: 4 },
  primaryButtonText: { color: "#fff", fontSize: 16, fontFamily: "Sora_600SemiBold" },
  errorBox: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 10, borderWidth: 1 },
  errorText: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular" },
});