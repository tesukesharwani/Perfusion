export type NetworkQuality = "online" | "weak" | "uncertain" | "offline";

export interface NetInfoLikeState {
  type?: string | null;
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
  details?: {
    cellularGeneration?: string | null;
    isConnectionExpensive?: boolean | null;
    effectiveType?: string | null;
    downlink?: number | null;
    rtt?: number | null;
  } | null;
}

export interface NetworkStatusSnapshot {
  status: NetworkQuality;
  isOffline: boolean;
  isWeak: boolean;
  isUncertain: boolean;
  /** Whether TanStack Query should allow queries/refetches to run. */
  isOnlineForQueries: boolean;
  connectionType: string;
  cellularGeneration: string | null;
}

const WEAK_CELLULAR_GENERATIONS = new Set(["2g", "3g", "slow-2g"]);

/**
 * Classifies NetInfo / browser connectivity without claiming internet access
 * merely because the device is connected to Wi-Fi.
 * - isConnected === false OR isInternetReachable === false -> "offline"
 * - isConnected === null OR isInternetReachable === null   -> "uncertain"
 * - confirmed reachable + slow cellular (2g/3g) or weak metrics -> "weak"
 * - confirmed reachable otherwise                          -> "online"
 */
export function classifyNetInfoState(state: NetInfoLikeState): NetworkStatusSnapshot {
  const connectionType = typeof state.type === "string" && state.type ? state.type : "unknown";
  const rawGen = state.details?.cellularGeneration ?? state.details?.effectiveType ?? null;
  const cellularGeneration = typeof rawGen === "string" && rawGen ? rawGen.toLowerCase() : null;

  if (state.isConnected === false || state.isInternetReachable === false) {
    return {
      status: "offline",
      isOffline: true,
      isWeak: false,
      isUncertain: false,
      isOnlineForQueries: false,
      connectionType,
      cellularGeneration,
    };
  }

  if (state.isConnected === null || state.isInternetReachable === null) {
    return {
      status: "uncertain",
      isOffline: false,
      isWeak: false,
      isUncertain: true,
      // Allow queries to attempt with existing request timeouts while reachability is being probed,
      // without falsely claiming confirmed internet connectivity.
      isOnlineForQueries: true,
      connectionType,
      cellularGeneration,
    };
  }

  const downlink = typeof state.details?.downlink === "number" ? state.details.downlink : null;
  const rtt = typeof state.details?.rtt === "number" ? state.details.rtt : null;
  const slowByCellular =
    (connectionType === "cellular" || cellularGeneration === "slow-2g") &&
    cellularGeneration !== null &&
    WEAK_CELLULAR_GENERATIONS.has(cellularGeneration);
  const slowByMetrics =
    (downlink !== null && downlink > 0 && downlink < 0.7) ||
    (rtt !== null && rtt >= 400);

  if (slowByCellular || slowByMetrics) {
    return {
      status: "weak",
      isOffline: false,
      isWeak: true,
      isUncertain: false,
      isOnlineForQueries: true,
      connectionType,
      cellularGeneration,
    };
  }

  return {
    status: "online",
    isOffline: false,
    isWeak: false,
    isUncertain: false,
    isOnlineForQueries: true,
    connectionType,
    cellularGeneration,
  };
}

export function shouldPauseBackgroundRequests(snapshot: NetworkStatusSnapshot): boolean {
  return snapshot.isOffline;
}
