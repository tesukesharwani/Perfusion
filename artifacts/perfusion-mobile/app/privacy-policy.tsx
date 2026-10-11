import React from "react";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import policy from "../../../lib/legal/privacy-policy.json";

export default function PrivacyPolicyScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to login"
        testID="privacy-back-login"
        onPress={() => router.canGoBack() ? router.back() : router.replace("/login")}
        style={styles.back}
      >
        <Text style={{ color: colors.primary, fontFamily: "Sora_600SemiBold" }}>← Back</Text>
      </Pressable>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 20) + 20 }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{policy[0]}</Text>
        <Text style={[styles.brand, { color: colors.primary }]}>{policy[1]}</Text>
        {policy.slice(2).map((paragraph, index) => {
          const heading = /^\d+\.\s/.test(paragraph);
          return (
            <Text
              key={index}
              accessibilityRole={heading ? "header" : undefined}
              selectable
              style={[heading ? styles.heading : styles.paragraph, { color: colors.foreground }]}
            >
              {paragraph}
            </Text>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 24, paddingVertical: 16, minHeight: 48 },
  content: { paddingHorizontal: 24 },
  title: { fontSize: 24, fontFamily: "Sora_700Bold", marginBottom: 8 },
  brand: { fontSize: 18, fontFamily: "Sora_600SemiBold", marginBottom: 8 },
  heading: { fontSize: 17, lineHeight: 25, fontFamily: "Sora_600SemiBold", marginTop: 24, marginBottom: 4 },
  paragraph: { fontSize: 14, lineHeight: 23, fontFamily: "Inter_400Regular", marginTop: 12 },
});
