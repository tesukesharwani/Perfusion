import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { useNetworkStatus } from "@/contexts/NetworkContext";
import { computeAdaptivePollInterval } from "@/lib/adaptive-polling";

/**
 * Returns an adaptive React Query refetchInterval that:
 * - Pauses when the screen is inactive, the app is backgrounded, or device is offline.
 * - Slows to 35-45s on weak (2G/3G) connections.
 * - Uses baseMs (e.g. 15s) on normal connections.
 */
export function useAdaptivePollInterval(
  baseMs: number,
  active = true,
  weakMs?: number,
): number | false {
  const { isOffline, isWeak } = useNetworkStatus();
  const [foreground, setForeground] = useState(AppState.currentState === "active");

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
    });
    return () => sub.remove();
  }, []);

  return computeAdaptivePollInterval({
    baseMs,
    weakMs,
    isActive: active && foreground,
    isOffline,
    isWeak,
  });
}
