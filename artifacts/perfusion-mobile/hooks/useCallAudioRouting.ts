import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { callManager, useAudioDeviceStatus } from "@stream-io/video-react-native-sdk";
import { getCallsModule } from "@/lib/native-calls";

import type { AudioSession } from "expo-callkit-telecom";

type AudioOwner = "native" | "stream";
type StreamAudioStatus = Awaited<ReturnType<typeof callManager.audioDevices.getStatus>>;
type CallKitAudio = Pick<
  typeof import("expo-callkit-telecom"),
  | "getAudioSession"
  | "addAudioRouteChangedListener"
  | "addAudioSessionActivatedListener"
  | "addAudioSessionDeactivatedListener"
  | "setAudioSessionPortOverride"
>;

const ROUTE_CONFIRM_TIMEOUT_MS = 3_000;
const ROUTE_POLL_INTERVAL_MS = 150;

function isSpeakerEndpoint(endpointType: string | undefined): boolean {
  return endpointType?.toLowerCase().includes("speaker") === true;
}

function isSpeakerRoute(session: AudioSession | null): boolean {
  return session?.currentRoute.outputs.some((output) =>
    output.portType.toLowerCase().includes("speaker"),
  ) === true;
}

function preferredNonSpeakerDevice(status: StreamAudioStatus, previousId: string | null) {
  const nonSpeakers = status.devices.filter((device) => !isSpeakerEndpoint(device.type));
  return (
    nonSpeakers.find((device) => device.id === previousId) ??
    nonSpeakers.find((device) => device.type.toLowerCase().includes("bluetooth")) ??
    nonSpeakers.find((device) => device.type.toLowerCase().includes("wired")) ??
    nonSpeakers.find((device) => device.type.toLowerCase().includes("earpiece")) ??
    nonSpeakers[0]
  );
}

function hasSelectedStreamRoute(status: StreamAudioStatus | null): status is StreamAudioStatus {
  return status?.selectedDeviceId !== undefined &&
    status.devices.some((device) => device.id === status.selectedDeviceId);
}

/** Routes speaker taps through the native session that actually owns this call. */
export function useCallAudioRouting(owner: AudioOwner) {
  const streamStatus = useAudioDeviceStatus();
  const [nativeSession, setNativeSession] = useState<AudioSession | null>(null);
  const [streamRoute, setStreamRoute] = useState<StreamAudioStatus | null>(null);
  const [routingPending, setRoutingPending] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const preferredNonSpeakerId = useRef<string | null>(null);
  const callsRef = useRef<CallKitAudio | null>(null);
  const mounted = useRef(false);
  const requestId = useRef(0);
  const requestLocked = useRef(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishPoll = useRef<(() => void) | null>(null);

  const publishNativeSession = useCallback((session: AudioSession) => {
    if (!mounted.current) return;
    setNativeSession(session);
    setRouteError(null);
  }, []);

  const publishStreamStatus = useCallback((status: StreamAudioStatus) => {
    if (!mounted.current) return;
    setStreamRoute(status);
    setRouteError(null);
    if (!isSpeakerEndpoint(status.currentEndpointType) && status.selectedDeviceId) {
      preferredNonSpeakerId.current = status.selectedDeviceId;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current += 1;
      requestLocked.current = false;
      if (pollTimer.current !== null) clearTimeout(pollTimer.current);
      pollTimer.current = null;
      finishPoll.current?.();
      finishPoll.current = null;
    };
  }, []);

  useEffect(() => {
    if (owner === "native") {
      let active = true;
      let routeSubscription: { remove(): void } | undefined;
      let activationSubscription: { remove(): void } | undefined;
      let deactivationSubscription: { remove(): void } | undefined;
      let appStateSubscription: { remove(): void } | undefined;

      const refreshNativeRoute = (session?: AudioSession) => {
        if (!active) return;
        try {
          const calls = callsRef.current;
          if (!calls) return;
          publishNativeSession(session ?? calls.getAudioSession());
          setRouteError(null);
        } catch {
          if (active) setRouteError("Could not read the call's active audio route.");
        }
      };

      const modulePromise = Platform.OS === "ios"
        ? getCallsModule()
        : import("expo-callkit-telecom");
      void modulePromise
        .then((calls) => {
          if (!active || !calls) return;
          callsRef.current = calls;
          routeSubscription = calls.addAudioRouteChangedListener((event) => {
            try {
              refreshNativeRoute({
                ...calls.getAudioSession(),
                currentRoute: event.currentRoute,
              });
            } catch {
              if (active) setRouteError("Could not read the call's active audio route.");
            }
          });
          activationSubscription = calls.addAudioSessionActivatedListener(() => refreshNativeRoute());
          deactivationSubscription = calls.addAudioSessionDeactivatedListener(() => refreshNativeRoute());
          appStateSubscription = AppState.addEventListener("change", (state) => {
            if (state === "active") refreshNativeRoute();
          });
          refreshNativeRoute();
        })
        .catch(() => {
          if (active) setRouteError("The native call audio route is unavailable. Update the app to continue.");
        });

      return () => {
        active = false;
        routeSubscription?.remove();
        activationSubscription?.remove();
        deactivationSubscription?.remove();
        appStateSubscription?.remove();
        callsRef.current = null;
      };
    }

    let active = true;
    const refreshStreamRoute = () => {
      void callManager.audioDevices.getStatus()
        .then((status) => {
          if (active) publishStreamStatus(status);
        })
        .catch(() => {
          if (active) setRouteError("Could not read the active call audio route.");
        });
    };
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshStreamRoute();
    });
    refreshStreamRoute();
    return () => {
      active = false;
      appStateSubscription.remove();
    };
  }, [owner, publishNativeSession, publishStreamStatus]);

  useEffect(() => {
    if (owner === "stream" && streamStatus) publishStreamStatus(streamStatus);
  }, [owner, streamStatus, publishStreamStatus]);

  const speakerOn = owner === "native"
    ? isSpeakerRoute(nativeSession)
    : isSpeakerEndpoint(streamRoute?.currentEndpointType);
  const routeReady = owner === "native"
    ? nativeSession?.isActive === true && nativeSession.currentRoute.outputs.length > 0
    : hasSelectedStreamRoute(streamRoute);

  const toggleSpeaker = useCallback(async () => {
    if (requestLocked.current) return;
    requestLocked.current = true;
    const id = ++requestId.current;
    setRoutingPending(true);
    setRouteError(null);

    const active = () => mounted.current && requestId.current === id;
    const sleep = (duration: number) => new Promise<void>((resolve) => {
      pollTimer.current = setTimeout(() => {
        pollTimer.current = null;
        finishPoll.current = null;
        resolve();
      }, duration);
      finishPoll.current = resolve;
    });

    try {
      let targetSpeaker: boolean;
      if (owner === "native") {
        const calls = callsRef.current;
        if (!calls) throw new Error("The native call audio route is unavailable. Update the app to continue.");
        const status = calls.getAudioSession();
        publishNativeSession(status);
        targetSpeaker = !isSpeakerRoute(status);
        calls.setAudioSessionPortOverride(targetSpeaker);
      } else {
        const status = await callManager.audioDevices.getStatus();
        if (!active()) return;
        publishStreamStatus(status);
        if (!hasSelectedStreamRoute(status)) {
          throw new Error("Could not identify the active call audio route.");
        }
        targetSpeaker = !isSpeakerEndpoint(status.currentEndpointType);
        if (targetSpeaker) {
          const speaker = status.devices.find((device) => isSpeakerEndpoint(device.type));
          if (!speaker) throw new Error("Speaker audio is not available on this device.");
          callManager.audioDevices.select(speaker.id);
        } else {
          const device = preferredNonSpeakerDevice(status, preferredNonSpeakerId.current);
          if (!device) throw new Error("No earpiece, headset, or Bluetooth audio route is available.");
          preferredNonSpeakerId.current = device.id;
          callManager.audioDevices.select(device.id);
        }
      }

      const deadline = Date.now() + ROUTE_CONFIRM_TIMEOUT_MS;
      while (active() && Date.now() < deadline) {
        await sleep(ROUTE_POLL_INTERVAL_MS);
        if (!active()) return;

        if (owner === "native") {
          const calls = callsRef.current;
          if (!calls) throw new Error("The native call audio route is unavailable. Update the app to continue.");
          const status = calls.getAudioSession();
          publishNativeSession(status);
          if (status.isActive && status.currentRoute.outputs.length > 0 &&
            isSpeakerRoute(status) === targetSpeaker) return;
        } else {
          const status = await callManager.audioDevices.getStatus();
          if (!active()) return;
          publishStreamStatus(status);
          if (hasSelectedStreamRoute(status) &&
            isSpeakerEndpoint(status.currentEndpointType) === targetSpeaker) return;
        }
      }

      throw new Error(
        targetSpeaker
          ? "Speaker audio did not activate. Check your device's available audio routes."
          : "Speaker audio did not turn off. Check your device's available audio routes.",
      );
    } catch (error) {
      if (active()) {
        const message = error instanceof Error ? error.message : "Audio output could not be changed.";
        setRouteError(message);
        throw error instanceof Error ? error : new Error(message);
      }
    } finally {
      requestLocked.current = false;
      if (active()) setRoutingPending(false);
    }
  }, [owner, publishNativeSession]);

  return { speakerOn, routingPending, routeReady, routeError, toggleSpeaker };
}