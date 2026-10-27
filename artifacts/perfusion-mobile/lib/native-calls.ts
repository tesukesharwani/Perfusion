import { requireNativeModule, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import { apiFetch } from "@/hooks/useApi";
import { loginDiagnostic, observeDiagnosticCallImport, skipLoginDiagnosticStep } from "./ios-login-diagnostics";

import type {
  CallSession,
  IncomingCallEvent,
  PushTokenType,
} from "expo-callkit-telecom";

export interface NativeIncomingCall {
  bookingId: string;
  sessionGeneration?: string;
  callerName: string;
  callerRole: string;
  videoRoomUrl: string;
  serviceName?: string;
  subtitle?: string;
  patientName?: string;
  callType?: "voice" | "video";
}

interface NativeCallHandlers {
  onAnswered: (bookingId: string, sessionGeneration?: string) => Promise<void>;
  onEnded: (
    bookingId: string,
    sessionGeneration: string,
  ) => Promise<void>;
  onToken: (token: string, type: PushTokenType) => Promise<void>;
}

type CallsModule = typeof import("expo-callkit-telecom");

let callsModulePromise: Promise<CallsModule | null> | null = null;

export async function getCallsModule(): Promise<CallsModule | null> {
  if (Platform.OS === "web") return null;
  if (skipLoginDiagnosticStep("skipCallsImport", "calls.import.skipped")) return null;
  if (!callsModulePromise) {
    loginDiagnostic("calls.module.begin");
    if (Platform.OS === "ios") {
      // Do not evaluate the package's throwing module factory when it is absent.
      // Also contain failures from ensureNativeModulesAreInstalled, which runs
      // outside requireOptionalNativeModule's own lookup try/catch.
      let available = false;
      try {
        available = requireOptionalNativeModule("ExpoCallKitTelecom") != null;
      } catch {}
      if (!available) {
        loginDiagnostic("calls.module.unavailable");
        callsModulePromise = Promise.resolve(null);
        return callsModulePromise;
      }
    }
    loginDiagnostic("calls.import.begin");
    const moduleImport = import("expo-callkit-telecom");
    observeDiagnosticCallImport(moduleImport);
    callsModulePromise = moduleImport.catch(() => {
      loginDiagnostic("calls.module.failed");
      return null;
    });
  }
  return callsModulePromise;
}

type FullScreenCallModule = {
  canUseFullScreenIntent: () => boolean;
  openFullScreenIntentSettings: () => boolean;
};

function getFullScreenCallModule(): FullScreenCallModule | null {
  if (Platform.OS !== "android") return null;
  try {
    const module = requireNativeModule<FullScreenCallModule>("ExpoCallKitTelecom");
    return typeof module.canUseFullScreenIntent === "function" &&
      typeof module.openFullScreenIntentSettings === "function"
      ? module
      : null;
  } catch {
    // Expo Go and older native builds do not include this Android-only bridge.
    return null;
  }
}

export function getFullScreenCallAccess(): boolean | null {
  const module = getFullScreenCallModule();
  if (!module) return null;
  try {
    return module.canUseFullScreenIntent();
  } catch (error) {
    console.warn("[native-calls] Could not check full-screen call access", error);
    return null;
  }
}

export function openFullScreenCallSettings(): boolean {
  const module = getFullScreenCallModule();
  if (!module) return false;
  try {
    return module.openFullScreenIntentSettings();
  } catch (error) {
    console.warn("[native-calls] Could not open full-screen call settings", error);
    return false;
  }
}

function bookingIdFromSession(session: CallSession | null): string | null {
  const value = session?.incomingCallEvent?.metadata?.bookingId;
  return typeof value === "string" ? value : null;
}

function generationFromSession(session: CallSession | null): string | undefined {
  const value = session?.incomingCallEvent?.metadata?.sessionGeneration;
  return typeof value === "string" ? value : undefined;
}

function isSameCallSession(
  session: CallSession | null,
  bookingId: string,
  sessionGeneration: string,
): boolean {
  return (
    bookingIdFromSession(session) === bookingId &&
    generationFromSession(session) === sessionGeneration
  );
}

export async function getNativeActiveCallSession(): Promise<CallSession | null> {
  loginDiagnostic("calls.active.module.begin");
  const calls = await getCallsModule();
  loginDiagnostic("calls.active.module.end");
  if (!calls) return null;

  try {
    loginDiagnostic("calls.active.session.begin");
    const session = await calls.getActiveCallSession();
    loginDiagnostic("calls.active.session.end");
    return session;
  } catch (error) {
    loginDiagnostic("calls.active.session.failed");
    console.warn("[native-calls] Could not read the active system call", error);
    return null;
  }
}

/**
 * Clears a native call only when it is the exact session we are reconciling.
 * The generation check prevents a delayed end event from clearing a newer call.
 */
export async function endNativeCallForSession(
  bookingId: string,
  sessionGeneration: string,
  reason: "remoteEnded" | "failed" = "remoteEnded",
): Promise<boolean> {
  if (!sessionGeneration) return false;
  const calls = await getCallsModule();
  if (!calls) return false;

  try {
    const session = await calls.getActiveCallSession();
    if (!session || !isSameCallSession(session, bookingId, sessionGeneration)) {
      return false;
    }
    await calls.reportCallEnded(session.id, reason);
    return true;
  } catch (error) {
    console.warn("[native-calls] Could not clear the ended system call", error);
    return false;
  }
}

export async function initializeNativeCalls(
  handlers: NativeCallHandlers,
): Promise<() => void> {
  loginDiagnostic("calls.initialize.begin");
  if (skipLoginDiagnosticStep("skipCallsInitialize", "calls.initialize.skipped")) return () => {};
  const calls = await getCallsModule();
  if (!calls) {
    loginDiagnostic("calls.initialize.unavailable");
    if (Platform.OS === "android") {
      console.warn("[native-calls] Native call push integration is unavailable in this build");
    }
    return () => {};
  }

  loginDiagnostic("calls.module.ready");
  loginDiagnostic("calls.listeners.begin");
  loginDiagnostic("calls.listener.token.begin");
  const tokenSubscription = calls.addVoIPPushTokenUpdatedListener((event) => {
      if (event.token) {
        handlers.onToken(event.token, event.type).catch(() => {});
      }
    });
  loginDiagnostic("calls.listener.token.end");
  loginDiagnostic("calls.listener.answer.begin");
  const answerSubscription = calls.addCallAnsweredListener(async ({ id, requestId }) => {
      const session = await calls.getActiveCallSession();
      const bookingId = bookingIdFromSession(session);
      if (!bookingId) {
        await calls.failIncomingCallConnected(id, requestId);
        return;
      }

      try {
        await handlers.onAnswered(bookingId, generationFromSession(session));
        await calls.fulfillIncomingCallConnected(requestId);
      } catch {
        await calls.failIncomingCallConnected(id, requestId);
      }
    });
  loginDiagnostic("calls.listener.answer.end");
  loginDiagnostic("calls.listener.end.begin");
  const endSubscription = calls.addCallEndedListener(({ session }) => {
      const bookingId = bookingIdFromSession(session);
      const sessionGeneration = generationFromSession(session);
      if (bookingId && sessionGeneration) {
        handlers.onEnded(bookingId, sessionGeneration).catch((error) => {
          console.warn("[native-calls] Could not sync a system call end", error);
        });
      }
    });
  loginDiagnostic("calls.listener.end.end");
  const subscriptions = [tokenSubscription, answerSubscription, endSubscription];
  loginDiagnostic("calls.listeners.end");

  loginDiagnostic("calls.push.begin");
  loginDiagnostic("calls.voip.register.begin");
  calls.registerVoIPPush();
  loginDiagnostic("calls.voip.register.end");
  loginDiagnostic("calls.voip.token.begin");
  const currentToken = calls.getVoIPPushToken();
  loginDiagnostic("calls.voip.token.end");
  loginDiagnostic("calls.push.return");
  if (currentToken) {
    handlers.onToken(currentToken.token, currentToken.type).catch(() => {});
  }

  loginDiagnostic("calls.initialize.return");
  return () => subscriptions.forEach((subscription) => subscription.remove());
}

/** Reuse the native SDK token after foreground resume; never substitute an Expo token. */
export async function refreshNativeCallPushToken(
  onToken: NativeCallHandlers["onToken"],
): Promise<void> {
  const calls = await getCallsModule();
  if (!calls) return;
  calls.registerVoIPPush();
  const currentToken = calls.getVoIPPushToken();
  if (currentToken) await onToken(currentToken.token, currentToken.type);
}

export async function deregisterNativeCallToken(): Promise<void> {
  const calls = await getCallsModule();
  const token = calls?.getVoIPPushToken();
  if (!token) return;
  const response = await apiFetch("/api/push/mobile-token", {
    method: "DELETE",
    body: JSON.stringify({ token: token.token }),
  });
  if (!response.ok) throw new Error("Failed to remove native call token");
}

export async function reportNativeIncomingCall(
  incomingCall: NativeIncomingCall,
): Promise<boolean> {
  const calls = await getCallsModule();
  if (!calls) return false;

  if (incomingCall.sessionGeneration) {
    const activeSession = await getNativeActiveCallSession();
    if (
      activeSession &&
      isSameCallSession(
        activeSession,
        incomingCall.bookingId,
        incomingCall.sessionGeneration,
      )
    ) {
      return true;
    }
  }

  const event: IncomingCallEvent = {
    eventId: incomingCall.sessionGeneration || incomingCall.bookingId,
    serverCallId: incomingCall.sessionGeneration || incomingCall.bookingId,
    hasVideo: incomingCall.callType !== "voice",
    startedAt: new Date().toISOString(),
    caller: {
      id: `${incomingCall.callerRole}:${incomingCall.callerName}`,
      displayName: incomingCall.callerName,
    },
    metadata: {
      bookingId: incomingCall.bookingId,
      sessionGeneration: incomingCall.sessionGeneration,
      videoRoomUrl: incomingCall.videoRoomUrl,
      serviceName: incomingCall.serviceName,
      subtitle: incomingCall.subtitle,
      patientName: incomingCall.callerRole === "seeker" ? incomingCall.patientName || incomingCall.subtitle : undefined,
      callType: incomingCall.callType,
    },
  };

  try {
    await calls.reportIncomingCall(event);
    return true;
  } catch (error) {
    console.warn("[native-calls] Could not report an incoming system call", error);
    return false;
  }
}