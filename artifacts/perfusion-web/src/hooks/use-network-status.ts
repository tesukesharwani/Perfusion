import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

export type WebNetworkQuality = "online" | "weak" | "uncertain" | "offline";

export interface WebNetworkStatus {
  status: WebNetworkQuality;
  isOffline: boolean;
  isWeak: boolean;
  isUncertain: boolean;
  justReconnected: boolean;
}

type BrowserConnection = {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

const WEAK_EFFECTIVE_TYPES = new Set(["slow-2g", "2g", "3g"]);

function readBrowserNetworkStatus(): Omit<WebNetworkStatus, "justReconnected"> {
  if (typeof navigator === "undefined") {
    return { status: "uncertain", isOffline: false, isWeak: false, isUncertain: true };
  }

  if (!navigator.onLine) {
    return { status: "offline", isOffline: true, isWeak: false, isUncertain: false };
  }

  const connection = (navigator as Navigator & { connection?: BrowserConnection }).connection;
  if (!connection) {
    // navigator.onLine === true without Network Information API does not guarantee internet reachability.
    return { status: "uncertain", isOffline: false, isWeak: false, isUncertain: true };
  }

  const effectiveType = connection.effectiveType?.toLowerCase() ?? "";
  const downlink = typeof connection.downlink === "number" ? connection.downlink : null;
  const rtt = typeof connection.rtt === "number" ? connection.rtt : null;

  const isWeak =
    WEAK_EFFECTIVE_TYPES.has(effectiveType) ||
    (downlink !== null && downlink > 0 && downlink < 0.7) ||
    (rtt !== null && rtt >= 400);

  if (isWeak) {
    return { status: "weak", isOffline: false, isWeak: true, isUncertain: false };
  }

  return { status: "online", isOffline: false, isWeak: false, isUncertain: false };
}

export function useNetworkStatus(): WebNetworkStatus {
  const queryClient = useQueryClient();
  const [state, setState] = useState<Omit<WebNetworkStatus, "justReconnected">>(() =>
    readBrowserNetworkStatus(),
  );
  const [justReconnected, setJustReconnected] = useState(false);
  const wasOfflineRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = readBrowserNetworkStatus();
      setState(next);
      onlineManager.setOnline(!next.isOffline);

      if (next.isOffline) {
        wasOfflineRef.current = true;
        setJustReconnected(false);
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      } else if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setJustReconnected(true);
        void queryClient.invalidateQueries({ refetchType: "active" });
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          setJustReconnected(false);
          timerRef.current = null;
        }, 3200);
      }
    };

    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    const connection = (navigator as Navigator & { connection?: BrowserConnection }).connection;
    connection?.addEventListener?.("change", sync);

    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      connection?.removeEventListener?.("change", sync);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [queryClient]);

  return { ...state, justReconnected };
}
