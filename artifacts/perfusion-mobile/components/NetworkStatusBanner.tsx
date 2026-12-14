import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useNetworkStatus } from "@/contexts/NetworkContext";

export function NetworkStatusBanner() {
  const { isOffline, isWeak, justReconnected } = useNetworkStatus();
  const insets = useSafeAreaInsets();

  if (!isOffline && !isWeak && !justReconnected) {
    return null;
  }

  const config = isOffline
    ? {
        backgroundColor: "#7A2E4D",
        icon: "cloud-offline-outline" as const,
        message: "No internet connection — waiting to reconnect",
        testID: "network-banner-offline",
      }
    : isWeak
      ? {
          backgroundColor: "#9A5B13",
          icon: "cellular-outline" as const,
          message: "Weak internet connection — loading may be slower",
          testID: "network-banner-weak",
        }
      : {
          backgroundColor: "#1F6E4A",
          icon: "checkmark-circle-outline" as const,
          message: "Back online — refreshing data",
          testID: "network-banner-reconnected",
        };

  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      testID={config.testID}
      style={[
        styles.container,
        {
          paddingTop: Math.max(insets.top, 8) + 4,
          backgroundColor: config.backgroundColor,
        },
      ]}
    >
      <Ionicons name={config.icon} size={15} color="#FFFFFF" />
      <Text style={styles.text} numberOfLines={1}>
        {config.message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 90,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingBottom: 7,
  },
  text: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
});
