import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";
import { router } from "expo-router";
import { onlineManager, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/contexts/AuthContext";
import { AppAlert } from "@/components/AppAlert";
import { apiFetch, getBaseUrl, getStoredCookie } from "@/hooks/useApi";
import {
  endNativeCallForSession,
  getFullScreenCallAccess,
  getNativeActiveCallSession,
  initializeNativeCalls,
  openFullScreenCallSettings,
  reportNativeIncomingCall,
  refreshNativeCallPushToken,
} from "@/lib/native-calls";
import { createNativeCallRegistration } from "@/lib/native-call-registration";
import { getPushDeviceId } from "@/lib/push-device";
import { loginDiagnostic } from "@/lib/ios-login-diagnostics";

export interface IncomingCallData {
  bookingId: string;
  sessionGeneration?: string;
  callerName: string;
  callerRole: string;
  videoRoomUrl: string;
  serviceName?: string;
  subtitle?: string;
  callType?: "voice" | "video";
}

export interface ActiveCallSession {
  bookingId: string;
  mode?: "voice" | "video";
  generation?: string;
}

interface CallContextType {
  incomingCall: IncomingCallData | null;
  activeCall: ActiveCallSession | null;
  callMinimized: boolean;
  startActiveCall: (session: ActiveCallSession) => void;
  setCallMinimized: (minimized: boolean) => void;
  clearActiveCall: (session: ActiveCallSession) => void;
  acceptCall: (bookingId: string) => Promise<void>;
  declineCall: (bookingId: string) => Promise<void>;
  dismissCall: () => void;
}

const CallContext = createContext<CallContextType | null>(null);
const FULL_SCREEN_ACCESS_PROMPTED_KEY = "full-screen-call-access-prompted";

function sessionKey(
  call: Pick<IncomingCallData, "bookingId" | "sessionGeneration">,
) {
  return `${call.bookingId}:${call.sessionGeneration || ""}`;
}

function parseSseData(block: string): unknown | null {
  const data = block
    .split(/\r\n|\n|\r/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");
  if (!data) return null;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return null;
  }
}

async function getRequiredInstallationId(): Promise<string> {
  const installationId = await getPushDeviceId();
  if (!installationId.trim()) {
    throw new Error("This device does not have a valid installation identity.");
  }
  return installationId;
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const registrationUserIdRef = useRef(user?.id);
  registrationUserIdRef.current = user?.id;
  const queryClient = useQueryClient();
  const [incomingCall, setIncomingCall] = useState<IncomingCallData | null>(
    null
  );
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const endedSessionRef = useRef<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const nativeReportedSessionRef = useRef<string | null>(null);
  const incomingCheckInFlightRef = useRef<AbortController | null>(null);
  const accountRef = useRef(user?.id);
  const accountEpochRef = useRef(0);
  if (accountRef.current !== user?.id) {
    accountRef.current = user?.id;
    accountEpochRef.current += 1;
  }
  const callStateRef = useRef({ incomingCall, activeCall });
  callStateRef.current = { incomingCall, activeCall };

  const startActiveCall = useCallback((session: ActiveCallSession) => {
    const normalized = { ...session, generation: session.generation || undefined };
    if (endedSessionRef.current === `${normalized.bookingId}:${normalized.generation || ""}`) return;
    // A stale route must not replace or tear down an already mounted session.
    setActiveCall((current) =>
      current
        ? current
        : normalized,
    );
    setCallMinimized(false);
  }, []);
  const clearActiveCall = useCallback((session: ActiveCallSession) => {
    const generation = session.generation || undefined;
    endedSessionRef.current = `${session.bookingId}:${generation || ""}`;
    setActiveCall((current) =>
      current?.bookingId === session.bookingId && current.generation === generation
        ? null
        : current,
    );
  }, []);

  useEffect(() => {
    if (user) return;
    setActiveCall(null);
    setCallMinimized(false);
  }, [user]);

  useEffect(() => {
    if (Platform.OS !== "android" || !user?.id) return;
    let active = true;

    void (async () => {
      // Do not show a setup message when Android already permits full-screen
      // calls, or in Expo Go / older builds without the native bridge.
      if (getFullScreenCallAccess() !== false) return;
      const alreadyPrompted = await AsyncStorage.getItem(FULL_SCREEN_ACCESS_PROMPTED_KEY);
      if (!active || alreadyPrompted === "true") return;
      await AsyncStorage.setItem(FULL_SCREEN_ACCESS_PROMPTED_KEY, "true");
      if (!active) return;

      AppAlert.alert(
        "Enable full-screen call alerts",
        "Android has blocked full-screen call alerts, so incoming calls may appear only as banners. Enable access to show Answer and Decline over the lock screen.",
        [
          { text: "Not now", style: "cancel" },
          {
            text: "Open Settings",
            onPress: () => {
              if (!openFullScreenCallSettings()) {
                AppAlert.alert(
                  "Open Android settings",
                  "Find Perfusion in your phone's app settings and enable full-screen call alerts.",
                );
              }
            },
          },
        ],
      );
    })().catch((error) => {
      console.warn("[call-context] Could not check full-screen call access", error);
    });

    return () => { active = false; };
  }, [user?.id]);

  const checkIncomingCall = useCallback(async () => {
    if (!user?.id || AppState.currentState !== "active" || !onlineManager.isOnline() || incomingCheckInFlightRef.current) return;
    const epoch = accountEpochRef.current;
    const controller = new AbortController();
    incomingCheckInFlightRef.current = controller;
    const current = () => epoch === accountEpochRef.current && !controller.signal.aborted;
    try {
      let installationId: string;
      try {
        installationId = await getRequiredInstallationId();
      } catch (error) {
        if (!current()) return;
        setIncomingCall(null);
        console.warn(
          "[call-context] Could not load the installation identity for incoming calls",
          error,
        );
        return;
      }
      if (!current()) return;
      if (!installationId) {
        setIncomingCall(null);
        console.warn("[call-context] No installation identity is available for incoming calls");
        return;
      }
      const res = await apiFetch(
        `/api/call/incoming?installationId=${encodeURIComponent(installationId)}`,
        { signal: controller.signal },
      );
      if (res.ok) {
        const data = (await res.json()) as IncomingCallData | null;
        if (!current()) return;
        if (data?.bookingId) {
          const key = sessionKey(data);
          if (Platform.OS !== "web") {
            if (nativeReportedSessionRef.current === key) {
              setIncomingCall(null);
              return;
            }
            const nativeReported = await reportNativeIncomingCall(data);
            if (!current()) return;
            if (nativeReported) {
              nativeReportedSessionRef.current = key;
              setIncomingCall(null);
              return;
            }
          }
          setIncomingCall((current) =>
            current && sessionKey(current) === key ? current : data,
          );
        } else {
          setIncomingCall(null);
        }
      }
    } catch (error) {
      if (current()) console.warn("[call-context] Could not check for an incoming call", error);
    } finally {
      if (incomingCheckInFlightRef.current === controller) incomingCheckInFlightRef.current = null;
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user) {
      setIncomingCall(null);
      nativeReportedSessionRef.current = null;
      return;
    }
    const stop = () => {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
      incomingCheckInFlightRef.current?.abort();
      incomingCheckInFlightRef.current = null;
    };
    const resume = () => {
      stop();
      if (AppState.currentState !== "active") return;
      void checkIncomingCall();
      pollRef.current = setInterval(checkIncomingCall, 5000);
    };
    resume();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") resume();
      else stop();
    });
    const unsubscribeOnline = onlineManager.subscribe((isOnline) => {
      if (isOnline && AppState.currentState === "active") {
        void checkIncomingCall();
      }
    });
    return () => {
      stop();
      appState.remove();
      unsubscribeOnline();
    };
  }, [checkIncomingCall, user?.id]);

  const handleCallDeclinedEvent = useCallback(
    (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const event = payload as {
        type?: unknown;
        bookingId?: unknown;
        sessionGeneration?: unknown;
      };
      if (
        event.type !== "call_declined" ||
        typeof event.bookingId !== "string" ||
        typeof event.sessionGeneration !== "string" ||
        !event.sessionGeneration
      ) {
        return;
      }

      const { bookingId, sessionGeneration } = event;
      const current = callStateRef.current;
      const matchingActiveCall =
        current.activeCall?.bookingId === bookingId &&
        current.activeCall.generation === sessionGeneration;
      const matchingIncomingCall =
        current.incomingCall?.bookingId === bookingId &&
        current.incomingCall.sessionGeneration === sessionGeneration;
      const matchingCachedCall = queryClient
        .getQueriesData<{ sessionGeneration?: string }>({
          queryKey: ["call-status", bookingId],
        })
        .some(([, status]) => status?.sessionGeneration === sessionGeneration);

      if (!matchingActiveCall && !matchingIncomingCall && !matchingCachedCall) {
        return;
      }

      if (matchingIncomingCall) {
        setIncomingCall((call) =>
          call && sessionKey(call) === `${bookingId}:${sessionGeneration}`
            ? null
            : call,
        );
      }

      // The event wakes up the existing call screen; status remains server-owned.
      void queryClient.invalidateQueries({
        queryKey: ["call-status", bookingId],
      });
    },
    [queryClient],
  );

  useEffect(() => {
    if (!user || Platform.OS === "web") return;

    let active = true;
    let request: XMLHttpRequest | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleReconnect = () => {
      if (!active || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, 3000);
    };

    const connect = async () => {
      try {
        const cookie = await getStoredCookie();
        const installationId = await getRequiredInstallationId();
        if (!active) return;

        const query = installationId
          ? `?installationId=${encodeURIComponent(installationId)}`
          : "";
        const xhr = new XMLHttpRequest();
        request = xhr;
        let consumedLength = 0;
        let buffered = "";

        const consumeAvailableData = () => {
          if (xhr.readyState < 3) return;
          const responseText = xhr.responseText || "";
          buffered += responseText.slice(consumedLength);
          consumedLength = responseText.length;

          const blocks = buffered.split(/\r\n\r\n|\n\n|\r\r/);
          buffered = blocks.pop() || "";
          for (const block of blocks) {
            const payload = parseSseData(block);
            if (payload) handleCallDeclinedEvent(payload);
          }
        };

        const closeAndReconnect = () => {
          if (request === xhr) request = null;
          scheduleReconnect();
        };

        xhr.open(
          "GET",
          `${getBaseUrl().replace(/\/+$/, "")}/api/call-events${query}`,
        );
        xhr.withCredentials = true;
        xhr.setRequestHeader("Accept", "text/event-stream");
        xhr.setRequestHeader("X-Mobile-Client", "1");
        xhr.setRequestHeader("X-Client-Type", Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web");
        if (cookie) xhr.setRequestHeader("Cookie", cookie);
        xhr.onprogress = consumeAvailableData;
        xhr.onreadystatechange = () => {
          consumeAvailableData();
          if (xhr.readyState === 4) closeAndReconnect();
        };
        xhr.onerror = closeAndReconnect;
        xhr.send();
      } catch (error) {
        if (active) {
          console.warn("[call-context] Could not connect to call events", error);
        }
        scheduleReconnect();
      }
    };

    void connect();
    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const currentRequest = request;
      request = null;
      currentRequest?.abort();
    };
  }, [handleCallDeclinedEvent, user?.id, user?.role]);

  const reconcileNativeCall = useCallback(async () => {
    if (!user || Platform.OS === "web") return;
    loginDiagnostic("calls.reconcile.session.begin");
    let session: Awaited<ReturnType<typeof getNativeActiveCallSession>>;
    try {
      session = await getNativeActiveCallSession();
      loginDiagnostic("calls.reconcile.session.end");
    } catch (error) {
      loginDiagnostic("calls.reconcile.session.failed");
      throw error;
    }
    const bookingId = session?.incomingCallEvent?.metadata?.bookingId;
    const sessionGeneration =
      session?.incomingCallEvent?.metadata?.sessionGeneration;
    if (
      typeof bookingId !== "string" ||
      typeof sessionGeneration !== "string" ||
      !sessionGeneration
    ) {
      nativeReportedSessionRef.current = null;
      return;
    }

    const key = `${bookingId}:${sessionGeneration}`;
    try {
      const response = await apiFetch(`/api/call/status/${bookingId}`);
      if (!response.ok) return;
      const status: {
        status?: string;
        sessionGeneration?: string;
      } = await response.json();
      if (
        status.sessionGeneration !== sessionGeneration ||
        (status.status !== "ringing" && status.status !== "accepted")
      ) {
        await endNativeCallForSession(bookingId, sessionGeneration);
        if (nativeReportedSessionRef.current === key) {
          nativeReportedSessionRef.current = null;
        }
        setIncomingCall((current) =>
          current && sessionKey(current) === key ? null : current,
        );
        return;
      }
      nativeReportedSessionRef.current = key;
    } catch (error) {
      console.warn("[call-context] Could not reconcile the system call", error);
    }
  }, [user]);

  useEffect(() => {
    if (!user || Platform.OS === "web") return;
    if (AppState.currentState === "active") {
      reconcileNativeCall();
      checkIncomingCall();
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        reconcileNativeCall();
        checkIncomingCall();
      }
    });
    return () => subscription.remove();
  }, [checkIncomingCall, reconcileNativeCall, user]);

  useEffect(() => {
    if (!user || Platform.OS === "web") return;

    let cleanup = () => {};
    let cancelled = false;
    loginDiagnostic("calls.effect");
    const registration = createNativeCallRegistration(
      Platform.OS,
      () => !cancelled && registrationUserIdRef.current === user.id,
    );
    const pushAppState = AppState.addEventListener("change", (state) => {
      if (Platform.OS !== "android" || state !== "active" || cancelled) return;
      refreshNativeCallPushToken(registration.register).catch(() => {
        if (!cancelled) console.warn("[native-calls] Could not refresh native call push registration");
      });
    });
    initializeNativeCalls({
      onAnswered: async (bookingId, sessionGeneration) => {
        if (cancelled) return;
        const installationId = await getRequiredInstallationId();
        if (cancelled) return;
        const response = await apiFetch(`/api/call/accept/${bookingId}`, {
          method: "POST",
          body: JSON.stringify({
            sessionGeneration,
            ...(installationId ? { installationId } : {}),
          }),
        });
        if (!response.ok) throw new Error("Could not accept call");
        const result: { callType?: "voice" | "video"; sessionGeneration?: string } = await response.json();
        if (cancelled) return;
        setIncomingCall(null);
        router.push(`/call/${bookingId}?mode=${result.callType === "voice" ? "voice" : "video"}&generation=${result.sessionGeneration || ""}`);
      },
      onEnded: async (bookingId, sessionGeneration) => {
        if (cancelled) return;
        const statusResponse = await apiFetch(`/api/call/status/${bookingId}`);
        if (!statusResponse.ok) {
          throw new Error("Could not verify the call before ending it");
        }
        const status: {
          status?: string;
          sessionGeneration?: string;
          isCaller?: boolean;
        } = await statusResponse.json();
        if (cancelled) return;
        if (status.sessionGeneration !== sessionGeneration) {
          const key = `${bookingId}:${sessionGeneration}`;
          if (nativeReportedSessionRef.current === key) {
            nativeReportedSessionRef.current = null;
          }
          return;
        }
        const action =
          status.status === "accepted"
            ? "end"
            : status.status === "ringing"
              ? status.isCaller
                ? "cancel"
                : "decline"
              : null;
        if (action) {
          const installationId =
            action === "decline"
              ? await getRequiredInstallationId()
              : undefined;
          const response = await apiFetch(`/api/call/${action}/${bookingId}`, {
            method: "POST",
            body: JSON.stringify({
              sessionGeneration,
              ...(installationId ? { installationId } : {}),
            }),
          });
          if (!response.ok && response.status !== 404 && response.status !== 409) {
            throw new Error("Could not end the system call");
          }
        }
        const key = `${bookingId}:${sessionGeneration}`;
        if (nativeReportedSessionRef.current === key) {
          nativeReportedSessionRef.current = null;
        }
        setIncomingCall(null);
      },
      onToken: registration.register,
    }).then((dispose) => {
      loginDiagnostic("calls.initialize.continuation.begin");
      loginDiagnostic("calls.initialize.resolved");
      if (cancelled) dispose();
      else cleanup = dispose;
      loginDiagnostic("calls.initialize.continuation.end");
    }).catch((error) => {
      loginDiagnostic("calls.initialize.failed");
      if (!cancelled) console.warn("[call-context] Could not initialize native calls", error);
    });

    return () => {
      cancelled = true;
      registration.dispose();
      pushAppState.remove();
      cleanup();
    };
  }, [user?.id, user?.role]);

  const acceptCall = async (bookingId: string) => {
    const installationId = await getRequiredInstallationId();
    const response = await apiFetch(`/api/call/accept/${bookingId}`, {
      method: "POST",
      body: JSON.stringify({
        sessionGeneration: incomingCall?.sessionGeneration,
        ...(installationId ? { installationId } : {}),
      }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || "Could not accept call");
    }
    setIncomingCall(null);
  };

  const declineCall = async (bookingId: string) => {
    const installationId = await getRequiredInstallationId();
    const response = await apiFetch(`/api/call/decline/${bookingId}`, {
      method: "POST",
      body: JSON.stringify({
        sessionGeneration: incomingCall?.sessionGeneration,
        ...(installationId ? { installationId } : {}),
      }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data?.error || "Could not decline call");
    }
    setIncomingCall(null);
  };

  const dismissCall = () => setIncomingCall(null);

  return (
    <CallContext.Provider
      value={{ incomingCall, activeCall, callMinimized, startActiveCall, setCallMinimized, clearActiveCall, acceptCall, declineCall, dismissCall }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error("useCall must be used within CallProvider");
  return ctx;
}
