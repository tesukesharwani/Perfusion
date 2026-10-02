import { Feather } from "@expo/vector-icons";
import { router, Stack } from "expo-router";
import React from "react";
import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppAlert } from "@/components/AppAlert";
import { useColors } from "@/hooks/useColors";

const CONTACT_METHODS: {
  id: "phone" | "email";
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
  url: string;
  hint: string;
}[] = [
  {
    id: "phone",
    icon: "phone",
    label: "Phone",
    value: "9244893295",
    url: "tel:9244893295",
    hint: "Opens your phone app.",
  },
  {
    id: "email",
    icon: "mail",
    label: "Email",
    value: "mail@perfusionhealth.in",
    url: "mailto:mail@perfusionhealth.in",
    hint: "Opens your configured email app.",
  },
];

export default function HelpSupportScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const headerTopInset = Platform.OS === "web" ? 67 : insets.top;
  const footerInset =
    Platform.OS === "web" ? 34 : Math.max(insets.bottom, 20);

  const openContactMethod = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      AppAlert.alert(
        "Unable to open link",
        "Your device couldn't open the phone or email app.",
      );
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View
        style={[
          styles.header,
          {
            paddingTop: headerTopInset + 8,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          testID="help-support-back"
        >
          <Feather name="arrow-left" size={22} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>
          Help & Support
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={[styles.content, { paddingBottom: footerInset + 20 }]}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          Contact Support
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          Choose a contact method to reach the Perfusion support team.
        </Text>

        <View
          style={[
            styles.contactCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          {CONTACT_METHODS.map((method, index) => (
            <Pressable
              key={method.id}
              onPress={() => void openContactMethod(method.url)}
              style={[
                styles.contactRow,
                index < CONTACT_METHODS.length - 1 && {
                  borderBottomColor: colors.border,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                },
              ]}
              accessibilityRole="link"
              accessibilityLabel={`${method.label}: ${method.value}`}
              accessibilityHint={method.hint}
              testID={`help-support-${method.id}`}
            >
              <View
                style={[
                  styles.contactIcon,
                  { backgroundColor: colors.accent },
                ]}
              >
                <Feather
                  name={method.icon}
                  size={17}
                  color={colors.primary}
                />
              </View>
              <View style={styles.contactText}>
                <Text
                  style={[
                    styles.contactLabel,
                    { color: colors.mutedForeground },
                  ]}
                >
                  {method.label}
                </Text>
                <Text
                  style={[
                    styles.contactValue,
                    { color: colors.foreground },
                  ]}
                >
                  {method.value}
                </Text>
              </View>
              <Feather
                name="external-link"
                size={16}
                color={colors.mutedForeground}
              />
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    minHeight: 62,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingBottom: 8,
    flexDirection: "row",
    alignItems: "center",
  },
  backButton: {
    width: 42,
    height: 42,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  headerTitle: {
    flex: 1,
    fontSize: 19,
    fontFamily: "Sora_600SemiBold",
  },
  headerSpacer: { width: 42 },
  content: { paddingHorizontal: 20, paddingTop: 24 },
  sectionTitle: {
    fontSize: 17,
    fontFamily: "Sora_600SemiBold",
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    marginTop: 5,
    marginBottom: 18,
  },
  contactCard: {
    borderWidth: 1,
    overflow: "hidden",
  },
  contactRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 13,
  },
  contactIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  contactText: { flex: 1, minWidth: 0, gap: 3 },
  contactLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  contactValue: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
});