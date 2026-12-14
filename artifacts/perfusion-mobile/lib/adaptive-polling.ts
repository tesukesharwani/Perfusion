export interface AdaptivePollOptions {
  /** Base polling interval in ms on normal networks (e.g. 15_000). */
  baseMs: number;
  /** Interval in ms on weak/slow networks (defaults to 35_000 for 15s base, capped at 45_000). */
  weakMs?: number;
  /** Whether the screen/component is active and app is in foreground. */
  isActive: boolean;
  /** Whether the device is definitively offline. */
  isOffline: boolean;
  /** Whether connectivity is classified as weak (2G/3G or high latency/low downlink). */
  isWeak: boolean;
}

/**
 * Computes a React Query refetchInterval value (ms or false):
 * - Pauses (false) when inactive, backgrounded, or offline.
 * - Slows to 30-45s on weak networks to conserve rural bandwidth.
 * - Keeps baseMs (e.g. 15s) on normal networks.
 */
export function computeAdaptivePollInterval({
  baseMs,
  weakMs,
  isActive,
  isOffline,
  isWeak,
}: AdaptivePollOptions): number | false {
  if (!isActive || isOffline) {
    return false;
  }
  if (isWeak) {
    if (typeof weakMs === "number" && weakMs > 0) {
      return weakMs;
    }
    if (baseMs <= 20_000) return 35_000;
    return Math.min(Math.max(Math.round(baseMs * 1.5), 35_000), 45_000);
  }
  return baseMs;
}
