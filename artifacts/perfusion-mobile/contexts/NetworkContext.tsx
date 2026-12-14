import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import {
  classifyNetInfoState,
  type NetInfoLikeState,
  type NetworkStatusSnapshot,
} from "@/lib/network-status";

export interface NetworkContextValue extends NetworkStatusSnapshot {
  justReconnected: boolean;
}

const INITIAL_SNAPSHOT: NetworkStatusSnapshot = {
  status: "uncertain",
  isOffline: false,
  isWeak: false,
  isUncertain: true,
  isOnlineForQueries: true,
  connectionType: "unknown",
  cellularGeneration: null,
};

const NetworkContext = createContext<NetworkContextValue>({
  ...INITIAL_SNAPSHOT,
  justReconnected: false,
});

function toNetInfoLike(state: NetInfoState): NetInfoLikeState {
  const details =
    state.details && typeof state.details === "object"
      ? (state.details as {
          cellularGeneration?: string | null;
          isConnectionExpensive?: boolean | null;
        })
      : null;

  return {
    type: state.type,
    isConnected: state.isConnected,
    isInternetReachable: state.isInternetReachable,
    details,
  };
}

function readWebConnectivity(): NetInfoLikeState {
  if (typeof navigator === "undefined") {
    return { type: "unknown", isConnected: null, isInternetReachable: null, details: null };
  }
  const online = navigator.onLine;
  const connection = (
    navigator as Navigator & {
      connection?: { effectiveType?: string; downlink?: number; rtt?: number };
    }
  ).connection;

  return {
    type: online ? "unknown" : "none",
    isConnected: online,
    // Browser navigator.onLine only proves local link state, never guaranteed internet reachability.
    isInternetReachable: online ? (connection?.effectiveType ? true : null) : false,
    details: connection
      ? {
          effectiveType: connection.effectiveType ?? null,
          downlink: typeof connection.downlink === "number" ? connection.downlink : null,
          rtt: typeof connection.rtt === "number" ? connection.rtt : null,
        }
      : null,
  };
}

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [snapshot, setSnapshot] = useState<NetworkStatusSnapshot>(INITIAL_SNAPSHOT);
  const [justReconnected, setJustReconnected] = useState(false);
  const wasOfflineRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const applyState = (raw: NetInfoLikeState) => {
      const next = classifyNetInfoState(raw);
      setSnapshot(next);
      onlineManager.setOnline(next.isOnlineForQueries);

      if (next.isOffline) {
        wasOfflineRef.current = true;
        setJustReconnected(false);
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
      } else if (wasOfflineRef.current && (next.status === "online" || next.status === "weak")) {
        wasOfflineRef.current = false;
        setJustReconnected(true);
        void queryClient.invalidateQueries({ refetchType: "active" });
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(() => {
          setJustReconnected(false);
          reconnectTimerRef.current = null;
        }, 3200);
      }
    };

    if (Platform.OS === "web") {
      applyState(readWebConnectivity());
      const handleChange = () => applyState(readWebConnectivity());
      window.addEventListener("online", handleChange);
      window.addEventListener("offline", handleChange);
      const connection = (
        navigator as Navigator & {
          connection?: {
            addEventListener?: (type: string, listener: () => void) => void;
            removeEventListener?: (type: string, listener: () => void) => void;
          };
        }
      ).connection;
      connection?.addEventListener?.("change", handleChange);
      return () => {
        window.removeEventListener("online", handleChange);
        window.removeEventListener("offline", handleChange);
        connection?.removeEventListener?.("change", handleChange);
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      };
    }

    const unsubscribe = NetInfo.addEventListener((state) => {
      applyState(toNetInfoLike(state));
    });

    void NetInfo.fetch()
      .then((state) => applyState(toNetInfoLike(state)))
      .catch(() => {});

    const appStateSub = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "active") {
        void NetInfo.fetch()
          .then((state) => applyState(toNetInfoLike(state)))
          .catch(() => {});
      }
    });

    return () => {
      unsubscribe();
      appStateSub.remove();
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    };
  }, [queryClient]);

  return (
    <NetworkContext.Provider value={{ ...snapshot, justReconnected }}>
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetworkStatus(): NetworkContextValue {
  return useContext(NetworkContext);
}
