import { useEffect, useState } from "react";
import { useNetworkStatus } from "@/hooks/use-network-status";

/**
 * Adaptive polling interval for TanStack Query on Web:
 * - Pauses (false) when inactive, tab is hidden, or browser is offline.
 * - Increases to 35-45s on weak networks (2G/3G or high latency/low downlink).
 * - Preserves baseMs (e.g. 15s) on normal networks.
 */
export function useAdaptivePollInterval(
  baseMs: number,
  active = true,
  weakMs?: number,
): number | false {
  const { isOffline, isWeak } = useNetworkStatus();
  const [visible, setVisible] = useState(
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      setVisible(document.visibilityState !== "hidden");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  if (!active || !visible || isOffline) {
    return false;
  }
  if (isWeak) {
    if (typeof weakMs === "number" && weakMs > 0) return weakMs;
    if (baseMs <= 20_000) return 35_000;
    return Math.min(Math.max(Math.round(baseMs * 1.5), 35_000), 45_000);
  }
  return baseMs;
}
