import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { Tabs } from "expo-router";
import React from "react";
import { Platform, StyleSheet } from "react-native";

import { useColors } from "@/hooks/useColors";
import { loginDiagnostic, recordLoginLifecycle, skipLoginDiagnosticStep } from "@/lib/ios-login-diagnostics";

export default function TabLayout() {
  loginDiagnostic("tabs.render");
  React.useEffect(() => { loginDiagnostic("tabs.commit"); }, []);
  React.useEffect(() => {
    const instance = recordLoginLifecycle("tabs.mount");
    return () => { recordLoginLifecycle("tabs.unmount", instance); };
  }, []);
  const colors = useColors();
  const isIOS = Platform.OS === "ios";
  const skipBlur = isIOS && skipLoginDiagnosticStep("skipTabBarBlur", "tabs.blur.skipped");

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        // Each tab owns its safe-area-aware heading. Keeping the navigator
        // header hidden avoids a second, competing title bar on mobile.
        headerShown: false,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: {
          fontFamily: "Inter_600SemiBold",
          fontSize: 17,
        },
        tabBarStyle: {
          position: "absolute",
          backgroundColor: isIOS && !skipBlur ? "transparent" : colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontFamily: "Inter_500Medium",
          fontSize: 11,
        },
        tabBarBackground: isIOS && !skipBlur
          ? () => (
              <BlurView
                intensity={100}
                tint="systemChromeMaterial"
                style={StyleSheet.absoluteFill}
              />
            )
          : undefined,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Dashboard",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="consultations"
        options={{
          title: "Consultations",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="call-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="billing"
        options={{
          title: "Billing",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="receipt-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen name="bookings" options={{ href: null }} />
    </Tabs>
  );
}
