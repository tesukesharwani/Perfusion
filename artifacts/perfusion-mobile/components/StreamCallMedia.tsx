import { selectRemoteParticipant, hasLiveRemoteVideo } from "@/lib/call-participants";
import React, {
  type ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Linking,
  NativeModules,
  PanResponder,
  Pressable,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CallingState,
  hasPausedTrack,
  hasVideo,
  ParticipantView,
  StreamCall,
  StreamVideo,
  StreamVideoClient,
  useCall,
  useAutoEnterPiPEffect,
  useCallStateHooks,
} from "@stream-io/video-react-native-sdk";

import { useColors } from "@/hooks/useColors";
import { AppAlert } from "@/components/AppAlert";
import { BRAND_GRADIENT, END_CALL_GRADIENT, designTokens } from "@/constants/designTokens";
import { elevatedShadow } from "@/constants/nativeShadows";
import { useCallAudioRouting } from "@/hooks/useCallAudioRouting";
import { logCallDiagnostic } from "@/lib/consultation-call";
import { safeApiErrorMessage } from "@/lib/safe-api-error";
import { getNativeActiveCallSession } from "@/lib/native-calls";

interface StreamCredentials {
  apiKey: string;
  token: string;
  callId: string;
  callType: string;
  userId: string;
  userName: string;
  sessionGeneration: string;
}

interface StreamCallMediaProps {
  credentials: StreamCredentials;
  voiceCall: boolean;
  compact?: boolean;
  bookingId: string;
  participantTitle: string;
  participantSubtitle?: string;
  onEndCall: () => void;
  onMinimizeCall: () => void;
  onNavigateAway: () => void;
  endPending?: boolean;
  endError?: string | null;
}

const STREAM_CONNECT_TIMEOUT_MS = 25000;
const CAMERA_TRACK_TIMEOUT_MS = 5000;
const VIDEO_WAIT_TIMEOUT_MS = 8000;
let streamCallTeardownTail: Promise<void> = Promise.resolve();

async function waitForLiveCameraTrack(
  call: ReturnType<StreamVideoClient["call"]>,
  isCurrent: () => boolean = () => true,
): Promise<boolean> {
  const deadline = Date.now() + CAMERA_TRACK_TIMEOUT_MS;
  while (isCurrent() && Date.now() < deadline) {
    if (call.camera.state.mediaStream?.getVideoTracks()
      .some((track) => track.readyState === "live" && track.enabled)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

/**
 * Serialize teardown across call-host mounts. A failed native stop deliberately
 * leaves the tail rejected so a replacement cannot take over an uncertain
 * audio manager.
 */
function enqueueStreamCallTeardown(teardown: () => Promise<void>): Promise<void> {
  const retirement = streamCallTeardownTail.then(teardown);
  streamCallTeardownTail = retirement;
  void retirement.catch(() => undefined);
  return retirement;
}

export function StreamCallMedia({
  credentials,
  voiceCall,
  compact = false,
  bookingId,
  participantTitle,
  participantSubtitle,
  onEndCall,
  onMinimizeCall,
  onNavigateAway,
  endPending = false,
  endError,
}: StreamCallMediaProps) {
  const colors = useColors();
  const [client, setClient] = useState<StreamVideoClient | null>(null);
  const [call, setCall] = useState<ReturnType<StreamVideoClient["call"]> | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [initialCameraError, setInitialCameraError] = useState<string | null>(null);
  const [cleanupPending, setCleanupPending] = useState(false);
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [audioOwner, setAudioOwner] = useState<"native" | "stream">("stream");

  useEffect(() => {
    let disposed = false;
    let timedOut = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let activeClient: StreamVideoClient | null = null;
    let activeCall: ReturnType<StreamVideoClient["call"]> | null = null;
    let connectionPromise: Promise<void> | null = null;
    let mediaSetupPromise: Promise<void> | null = null;
    let retirementPromise: Promise<void> | null = null;
    let connectedAudioOwner: "native" | "stream" = "stream";
    const isLive = () => !disposed && !timedOut;

    const retireAttempt = () => {
      if (!retirementPromise) {
        retirementPromise = enqueueStreamCallTeardown(async () => {
          // Finish in-flight device changes before stopping their shared manager.
          if (mediaSetupPromise) await mediaSetupPromise.catch(() => undefined);

          let teardownError: unknown;
          if (activeCall && activeCall.state.callingState !== CallingState.LEFT) {
            try {
              // Stream advances its leave generation so a late join cannot restore
              // the cancelled call to JOINED.
              await activeCall.leave();
            } catch (error) {
              teardownError = error;
            }
          }
          if (activeClient) {
            try {
              // Disconnect after leave to abort a coordinator/SFU join still pending.
              await activeClient.disconnectUser();
            } catch (error) {
              teardownError ??= error;
            }
          }
          // A cancelled join can continue its internal retry loop after the
          // first leave. Wait for its complete result, then check the real SDK
          // state and retire anything that late setup rejoined.
          if (connectionPromise) await connectionPromise.catch(() => undefined);
          if (activeCall && activeCall.state.callingState !== CallingState.LEFT) {
            try {
              await activeCall.leave();
            } catch (error) {
              teardownError ??= error;
            }
          }
          // The late join may also have completed client setup; finish client
          // cleanup after the final call leave and before releasing the queue.
          if (activeClient) {
            try {
              await activeClient.disconnectUser();
            } catch (error) {
              teardownError ??= error;
            }
          }
          if (teardownError) {
            const reason = teardownError instanceof Error ? ` ${teardownError.message}` : "";
            throw new Error(`Could not safely finish closing the previous call.${reason}`);
          }
        });
      }
      return retirementPromise;
    };

    const connect = async () => {
      // A replacement host may mount before the previous component's async leave
      // finishes; wait on the module-level barrier before acquiring audio ownership.
      await streamCallTeardownTail;
      if (!isLive()) return;

      const nativeSession = Platform.OS === "ios"
        ? await getNativeActiveCallSession()
        : await (await import("expo-callkit-telecom")).getActiveCallSession();
      if (!isLive()) return;
      const metadata = nativeSession?.incomingCallEvent?.metadata;
      const nativeOwnsAudio =
        metadata?.bookingId === bookingId &&
        metadata?.sessionGeneration === credentials.sessionGeneration &&
        (nativeSession?.status === "connecting" || nativeSession?.status === "connected");
      connectedAudioOwner = nativeOwnsAudio ? "native" : "stream";
      const setExternalOwner = NativeModules.StreamInCallManager?.setExternalAudioSessionManaged;
      if (nativeOwnsAudio && typeof setExternalOwner !== "function") {
        throw new Error("Please update the app to use reliable audio routing for native incoming calls.");
      }
      // Set BEFORE join: Stream starts its native audio manager during join.
      // The native integration keeps Telecom/CallKit ownership intact even when
      // Stream's CallingX-only setup would otherwise reset its managed flag.
      if (typeof setExternalOwner === "function") {
        await setExternalOwner(nativeOwnsAudio);
        if (!isLive()) return;
      }
      activeClient = new StreamVideoClient({
        apiKey: credentials.apiKey,
        user: { id: credentials.userId, name: credentials.userName },
        token: credentials.token,
      });
      logCallDiagnostic("stream_client_created", {
        bookingId, callId: credentials.callId, streamUserId: credentials.userId,
      });
      activeCall = activeClient.call(credentials.callType, credentials.callId);
      await activeCall.join({ create: false });
      logCallDiagnostic("stream_join_succeeded", {
        bookingId, callId: credentials.callId, callingState: activeCall.state.callingState,
      });
      if (!isLive()) return;
      mediaSetupPromise = (async () => {
        if (voiceCall) {
          await activeCall!.camera.disable();
          if (!isLive()) return;
        }
        await activeCall!.microphone.enable();
        if (!isLive()) return;
        if (!voiceCall) {
          try {
            await activeCall!.camera.enable();
            if (!isLive()) return;
            if (!(await waitForLiveCameraTrack(activeCall!, isLive))) {
              if (!isLive()) return;
              throw new Error("Camera video track could not be started.");
            }
          } catch {
            if (!isLive()) return;
            await activeCall!.camera.disable().catch(() => undefined);
            if (isLive()) {
              setInitialCameraError("Camera unavailable. Check camera access and try the Camera control again. Your audio call is still active.");
            }
          }
        }
      })();
      await mediaSetupPromise;
    };

    setClient(null);
    setCall(null);
    setConnectionError(null);
    setInitialCameraError(null);

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        timedOut = true;
        reject(new Error("The call is taking too long to connect. Check your connection and try again."));
      }, STREAM_CONNECT_TIMEOUT_MS);
    });

    connectionPromise = connect();
    void Promise.race([connectionPromise, timeoutPromise])
      .then(() => {
        if (timeout) clearTimeout(timeout);
        if (disposed || timedOut || !activeClient || !activeCall) return;
        setAudioOwner(connectedAudioOwner);
        setClient(activeClient);
        setCall(activeCall);
      })
      .catch(async (error: unknown) => {
        logCallDiagnostic("stream_join_failed", {
          bookingId, callId: credentials.callId, streamUserId: credentials.userId,
          code: (error as { code?: unknown } | null)?.code,
          errorName: error instanceof Error ? error.name : "Unknown",
          message: safeApiErrorMessage(error instanceof Error ? error.message : null, "Stream connection failed"),
        });
        if (timeout) clearTimeout(timeout);
        if (!disposed) setCleanupPending(true);
        let retirementSucceeded = true;
        // Keep actionable messages owned by this app, not raw SDK responses.
        const appMessage = error instanceof Error && [
          "The call is taking too long to connect. Check your connection and try again.",
          "Please update the app to use reliable audio routing for native incoming calls.",
        ].includes(error.message) ? error.message : null;
        let message = appMessage || "Could not join the secure Stream call. Check your connection and try again.";
        try {
          await retireAttempt();
        } catch (cleanupError) {
          retirementSucceeded = false;
          message = "The call could not be safely reset. Please restart the app before trying again.";
        }
        if (!disposed) {
          setConnectionError(message);
          setCleanupPending(false);
          setCleanupFailed(!retirementSucceeded);
        }
      });

    return () => {
      disposed = true;
      if (timeout) clearTimeout(timeout);
      void retireAttempt().catch((error: unknown) => {
        const reason = error instanceof Error ? ` ${error.message}` : "";
        console.error(`Stream call teardown failed; new calls are blocked for audio safety.${reason}`);
      });
    };
  }, [bookingId, credentials.apiKey, credentials.callId, credentials.callType, credentials.sessionGeneration, credentials.token, credentials.userId, credentials.userName, retryAttempt, voiceCall]);

  if (connectionError) {
    return (
      <View style={[styles.connecting, { backgroundColor: colors.callBackground }]}>
        <View style={styles.connectionGlyph}>
          <Ionicons name="videocam-outline" size={28} color="#FFFFFF" />
        </View>
        <Text style={styles.connectionError} accessibilityRole="alert">
          {connectionError}
        </Text>
        <Pressable
          onPress={() => {
            if (cleanupPending || cleanupFailed) return;
            setConnectionError(null);
            setRetryAttempt((attempt) => attempt + 1);
          }}
          disabled={cleanupPending || cleanupFailed}
          accessibilityState={{ disabled: cleanupPending || cleanupFailed }}
          testID="retry-stream-connection"
        >
          <LinearGradient
            colors={BRAND_GRADIENT}
            style={[
              styles.retryButton,
              (cleanupPending || cleanupFailed) && styles.retryButtonDisabled,
            ]}
          >
            <Text style={styles.retryButtonText}>
              {cleanupPending
                ? "Finishing cleanup…"
                : cleanupFailed
                  ? "Restart app to retry"
                  : "Try again"}
            </Text>
          </LinearGradient>
        </Pressable>
      </View>
    );
  }

  if (!client || !call) {
    return (
      <View style={[styles.connecting, { backgroundColor: colors.callBackground }]}>
        <LinearGradient colors={BRAND_GRADIENT} style={styles.connectionGlyph}>
          <Ionicons name={voiceCall ? "call-outline" : "videocam-outline"} size={28} color="#FFFFFF" />
        </LinearGradient>
        <Text style={styles.connectingText}>Connecting securely…</Text>
      </View>
    );
  }

  return (
    <StreamVideo client={client}>
      <StreamCall call={call}>
        <ActiveStreamCall
          audioOwner={audioOwner}
          voiceCall={voiceCall}
          compact={compact}
          bookingId={bookingId}
          participantTitle={participantTitle}
          participantSubtitle={participantSubtitle}
          localDisplayName={credentials.userName}
          initialCameraError={initialCameraError}
          onEndCall={onEndCall}
          onMinimizeCall={onMinimizeCall}
          onNavigateAway={onNavigateAway}
          endPending={endPending}
          endError={endError}
        />
      </StreamCall>
    </StreamVideo>
  );
}

function ActiveStreamCall({
  audioOwner,
  voiceCall,
  compact,
  bookingId,
  participantTitle,
  participantSubtitle,
  localDisplayName,
  initialCameraError,
  onEndCall,
  onMinimizeCall,
  onNavigateAway,
  endPending,
  endError,
}: {
  audioOwner: "native" | "stream";
  voiceCall: boolean;
  compact: boolean;
  bookingId: string;
  participantTitle: string;
  participantSubtitle?: string;
  localDisplayName: string;
  initialCameraError: string | null;
  onEndCall: () => void;
  onMinimizeCall: () => void;
  onNavigateAway: () => void;
  endPending: boolean;
  endError?: string | null;
}) {
  useAutoEnterPiPEffect(false);
  const call = useCall();
  const {
    useRemoteParticipants,
    useLocalParticipant,
    useCallCallingState,
    useCameraState,
    useMicrophoneState,
  } = useCallStateHooks();
  const remoteParticipants = useRemoteParticipants();
  const localParticipant = useLocalParticipant();
  const remoteParticipant = selectRemoteParticipant(remoteParticipants, localParticipant?.userId);
  const callingState = useCallCallingState();
  const { isMute: cameraMuted, isTogglePending: cameraTogglePending } = useCameraState({ optimisticUpdates: false });
  const { isMute: muted, isTogglePending: microphoneTogglePending } = useMicrophoneState({ optimisticUpdates: false });
  const cameraOn = !cameraMuted;
  const {
    speakerOn,
    routingPending,
    routeReady,
    routeError,
    toggleSpeaker: changeSpeakerRoute,
  } = useCallAudioRouting(audioOwner);
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [videoActive, setVideoActive] = useState(!voiceCall);
  const [upgradingToVideo, setUpgradingToVideo] = useState(false);
  const [controlError, setControlError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(initialCameraError);
  const [controlsVisible, setControlsVisible] = useState(true);
  const controlsOpacity = useRef(new Animated.Value(1)).current;
  const hideControlsTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callStartedAt = useRef<number | null>(null);
  const cameraActionInFlight = useRef(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const dragPosition = useRef({ x: 0, y: 0 });
  const dragOrigin = useRef({ x: 0, y: 0 });
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;

  useEffect(() => {
    if (remoteParticipant && callStartedAt.current === null) {
      callStartedAt.current = Date.now();
    }
  }, [remoteParticipant]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (callStartedAt.current !== null) {
        setElapsedSeconds(Math.floor((Date.now() - callStartedAt.current) / 1000));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const revealControls = useCallback(() => {
    if (hideControlsTimeout.current) clearTimeout(hideControlsTimeout.current);
    setControlsVisible(true);
    Animated.timing(controlsOpacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    if (!compact) {
      hideControlsTimeout.current = setTimeout(() => {
        Animated.timing(controlsOpacity, { toValue: 0, duration: 280, useNativeDriver: true }).start(({ finished }) => {
          if (finished) setControlsVisible(false);
        });
      }, 4000);
    }
  }, [compact, controlsOpacity]);

  useEffect(() => {
    revealControls();
    return () => {
      if (hideControlsTimeout.current) clearTimeout(hideControlsTimeout.current);
    };
  }, [revealControls]);

  const panResponder = useMemo(() => {
    const baseLeft = window.width - 128;
    const baseTop = insets.top + 108;
    const minX = Math.min(0, 14 - baseLeft);
    const minY = insets.top + 12 - baseTop;
    const maxY = window.height - insets.bottom - 164 - baseTop;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
      onPanResponderGrant: () => {
        dragOrigin.current = { ...dragPosition.current };
        revealControls();
      },
      onPanResponderMove: (_event, gesture) => {
        const x = Math.max(minX, Math.min(0, dragOrigin.current.x + gesture.dx));
        const y = Math.max(minY, Math.min(maxY, dragOrigin.current.y + gesture.dy));
        dragPosition.current = { x, y };
        pan.setValue({ x, y });
      },
      onPanResponderRelease: () => {
        const currentX = dragPosition.current.x;
        const snapX = currentX < minX / 2 ? minX : 0;
        dragPosition.current = { ...dragPosition.current, x: snapX };
        Animated.spring(pan, {
          toValue: dragPosition.current,
          damping: 18,
          stiffness: 180,
          useNativeDriver: false,
        }).start();
      },
    });
  }, [insets.bottom, insets.top, pan, revealControls, window.height, window.width]);

  const remoteVideoActive = hasLiveRemoteVideo(remoteParticipants, localParticipant?.userId);

  const ensureCameraPermission = useCallback(async () => {
    if (Platform.OS === "web") return false;
    try {
      const current = await ImagePicker.getCameraPermissionsAsync();
      const permission = current.granted
        ? current
        : await ImagePicker.requestCameraPermissionsAsync();
      if (permission.granted) return true;

      const message = permission.canAskAgain
        ? "Camera permission is required to enable video. Your audio call will continue."
        : "Camera permission is blocked. Enable camera access in Settings to use video. Your audio call will continue.";
      setCameraError(message);
      if (!permission.canAskAgain) {
        AppAlert.alert("Camera permission required", message, [
          { text: "Not now", style: "cancel" },
          {
            text: "Open Settings",
            onPress: () => { void Linking.openSettings().catch(() => undefined); },
          },
        ]);
      }
      return false;
    } catch {
      setCameraError("Camera permission could not be checked. Your audio call is still active.");
      return false;
    }
  }, []);

  const enableLocalCameraForVideo = useCallback(async () => {
    if (!call) return false;
    if (cameraOn) {
      setVideoActive(true);
      setCameraError(null);
      return true;
    }
    if (cameraActionInFlight.current) return false;

    cameraActionInFlight.current = true;
    setUpgradingToVideo(true);
    setCameraError(null);
    try {
      if (!(await ensureCameraPermission())) return false;

      // Enable video on the current Stream call; do not leave or rejoin the session.
      await call.camera.enable();
      if (!(await waitForLiveCameraTrack(call))) {
        throw new Error("The camera video track could not be started.");
      }

      setVideoActive(true);
      return true;
    } catch (error) {
      await call.camera.disable().catch(() => undefined);
      const reason = error instanceof Error ? error.message : "Camera could not be enabled.";
      setCameraError(`${reason} Your audio call is still active.`);
      return false;
    } finally {
      cameraActionInFlight.current = false;
      setUpgradingToVideo(false);
    }
  }, [call, cameraOn, ensureCameraPermission]);

  useEffect(() => {
    if (!voiceCall || !remoteVideoActive) return;

    // Show incoming video without opting this participant into camera use.
    setVideoActive(true);
  }, [remoteVideoActive, voiceCall]);

  const toggleMicrophone = async () => {
    try {
      await call?.microphone.toggle();
      setControlError(null);
    } catch {
      setControlError("Microphone could not be changed. Check microphone permissions.");
    }
  };

  const toggleCamera = async () => {
    if (!call || cameraActionInFlight.current) return;
    if (!cameraOn) {
      await enableLocalCameraForVideo();
      return;
    }

    cameraActionInFlight.current = true;
    try {
      await call.camera.disable();
      setCameraError(null);
    } catch {
      setCameraError("Camera could not be changed. Your audio call is still active.");
    } finally {
      cameraActionInFlight.current = false;
    }
  };

  const flipCamera = async () => {
    try {
      await call?.camera.flip();
      setControlError(null);
    } catch {
      setControlError("Camera could not be flipped.");
    }
  };

  const toggleSpeaker = async () => {
    try {
      await changeSpeakerRoute();
      setControlError(null);
    } catch (error) {
      setControlError(error instanceof Error ? error.message : "Audio output could not be changed.");
    }
  };

  const openCaseFile = (focus?: "summary" | "advisory") => {
    revealControls();
    onNavigateAway();
    const destination = focus
      ? `/case-file/${encodeURIComponent(bookingId)}?focus=${focus}`
      : `/case-file/${encodeURIComponent(bookingId)}`;
    router.push(destination as never);
  };

  const stateText = String(callingState || "").toLowerCase();
  const connectionLabel = stateText.includes("reconnect")
    ? "Reconnecting"
    : remoteParticipant
      ? videoActive && hasVideo(remoteParticipant) && !remoteVideoActive
        ? "Connecting video"
        : "Connected"
      : "Connecting";
  const statusColor = connectionLabel === "Connected"
    ? designTokens.color.greenBright
    : connectionLabel === "Reconnecting"
      ? designTokens.color.gold
      : designTokens.color.coral;
  const durationLabel = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, "0")}:${String(elapsedSeconds % 60).padStart(2, "0")}`;
  const fallbackName = participantTitle.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");

  if (compact) {
    return (
      <View style={styles.compactStage}>
        {remoteParticipant ? (
          <ParticipantView
            participant={remoteParticipant}
            style={styles.participantFill}
            objectFit="cover"
            videoZOrder={0}
            ParticipantVideoFallback={CallVideoFallback}
          />
        ) : (
          <LinearGradient colors={BRAND_GRADIENT} style={styles.compactWaiting}>
            <Text style={styles.compactInitials}>{fallbackName || "P"}</Text>
          </LinearGradient>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container} onTouchStart={revealControls}>
      {!videoActive || !remoteParticipant ? (
        <LinearGradient colors={BRAND_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.waitingStage}>
          <View style={styles.waitingAvatar}>
            <Text style={styles.waitingInitials}>{fallbackName || "P"}</Text>
          </View>
          <Text style={styles.waitingTitle}>{participantTitle}</Text>
          {!!participantSubtitle && <Text style={styles.waitingSubtitle}>{participantSubtitle}</Text>}
          {videoActive && <Text style={styles.voiceCallLabel}>{connectionLabel === "Reconnecting" ? "Reconnecting…" : "Connecting to the other participant…"}</Text>}
          {voiceCall && !videoActive && <Text style={styles.voiceCallLabel}>Voice consultation</Text>}
        </LinearGradient>
      ) : (
        <View style={styles.remoteStage}>
          <ParticipantView
            participant={remoteParticipant}
            style={styles.participantFill}
            objectFit="cover"
            videoZOrder={0}
            ParticipantVideoFallback={CallVideoFallback}
          />
        </View>
      )}

      {videoActive && (
        <Animated.View
          style={[styles.selfView, { top: insets.top + 108, right: 16, transform: pan.getTranslateTransform() }]}
          {...panResponder.panHandlers}
          accessibilityLabel="Your draggable camera preview"
        >
          {localParticipant && cameraOn ? (
            <ParticipantView
              participant={localParticipant}
              style={styles.participantFill}
              objectFit="cover"
              videoZOrder={1}
              ParticipantVideoFallback={CallVideoFallback}
            />
          ) : cameraOn ? (
            <View style={styles.videoFallback}>
              <Ionicons name="videocam-outline" size={22} color="#FFFFFF" />
              <Text style={styles.videoFallbackText}>Connecting camera…</Text>
            </View>
          ) : (
            <LinearGradient colors={["#5A4250", designTokens.color.callScrim]} style={styles.selfPlaceholder}>
              <Ionicons name="videocam-off-outline" size={22} color="#FFFFFF" />
              <Text style={styles.selfInitials}>{cameraError ? "Camera unavailable" : "Camera off"}</Text>
            </LinearGradient>
          )}
          <View style={styles.selfLabel}>
            <Text style={styles.selfLabelText}>You</Text>
          </View>
          {muted && (
            <View style={styles.selfMuteBadge} accessibilityLabel="Your microphone is muted" testID="stream-self-muted">
              <Ionicons name="mic-off" size={12} color={designTokens.color.card} />
            </View>
          )}
        </Animated.View>
      )}

      {controlsVisible && (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: controlsOpacity }]} pointerEvents="box-none">
          <LinearGradient
            colors={["rgba(30,12,22,.76)", "rgba(30,12,22,0)"]}
            style={styles.topScrim}
            pointerEvents="none"
          />
          <LinearGradient
            colors={["rgba(30,12,22,0)", "rgba(30,12,22,.82)"]}
            style={styles.bottomScrim}
            pointerEvents="none"
          />
          <View style={[styles.topBar, { top: insets.top + 12 }]} pointerEvents="box-none">
            <View style={styles.identityPill}>
              <View style={[styles.liveDot, { backgroundColor: statusColor }]} />
              <View style={styles.identityText}>
                <Text style={styles.identityTitle} numberOfLines={1}>{participantTitle}</Text>
                <Text style={styles.identityMeta} numberOfLines={1}>
                  {participantSubtitle ? `${participantSubtitle} · ` : ""}{durationLabel} · {connectionLabel}
                </Text>
              </View>
            </View>
            <Pressable
              style={({ pressed }) => [styles.topCaseButton, { opacity: pressed ? 0.78 : 1 }]}
              onPress={onMinimizeCall}
              onPressIn={revealControls}
              accessibilityRole="button"
              accessibilityLabel="Minimize call and explore app"
              testID="stream-minimize-call"
            >
              <Ionicons name="chevron-down-outline" size={22} color="#FFFFFF" />
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.topCaseButton, { opacity: pressed ? 0.78 : 1 }]}
              onPress={() => openCaseFile("summary")}
              onPressIn={revealControls}
              accessibilityRole="button"
              accessibilityLabel="Open Case File"
              testID="stream-open-case-file"
            >
              <Ionicons name="folder-outline" size={19} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={[styles.bottomStack, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
            <View style={styles.quickAccess}>
              <QuickAccess icon="chatbubble-ellipses-outline" label="Chat" onPress={() => openCaseFile()} testID="stream-open-chat" />
              <QuickAccess icon="folder-outline" label="Case File" onPress={() => openCaseFile("summary")} testID="stream-open-case-file-quick" />
              <QuickAccess icon="create-outline" label="Advise" onPress={() => openCaseFile("advisory")} testID="stream-open-advisory" />
            </View>
            <View style={styles.mainControls}>
              <StreamControl
                icon={muted ? "mic-off" : "mic"}
                label={muted ? "Unmute" : "Mute"}
                active={muted}
                onPress={() => void toggleMicrophone()}
                onPressIn={revealControls}
                disabled={microphoneTogglePending}
                accessibilityLabel={muted ? "Unmute microphone" : "Mute microphone"}
                testID="stream-toggle-microphone"
              />
              {voiceCall && !videoActive ? (
                <StreamControl
                  icon="videocam"
                  label={upgradingToVideo ? "Enabling…" : "Video"}
                  onPress={() => void enableLocalCameraForVideo()}
                  onPressIn={revealControls}
                  disabled={upgradingToVideo || cameraTogglePending}
                  accessibilityLabel={upgradingToVideo ? "Enabling video" : "Upgrade audio call to video"}
                  testID="stream-upgrade-to-video"
                />
              ) : videoActive ? (
                <StreamControl
                  icon={cameraOn ? "videocam" : "videocam-off"}
                  label={upgradingToVideo ? "Enabling…" : cameraOn ? "Camera on" : "Camera off"}
                  active={!cameraOn}
                  onPress={() => void toggleCamera()}
                  onPressIn={revealControls}
                  disabled={upgradingToVideo || cameraTogglePending}
                  accessibilityLabel={upgradingToVideo ? "Enabling camera" : cameraOn ? "Turn your camera off; call audio continues" : "Turn your camera on"}
                  testID="stream-toggle-camera"
                />
              ) : null}
              <StreamControl
                icon={speakerOn ? "volume-high" : "volume-medium"}
                label="Speaker"
                active={speakerOn}
                onPress={() => void toggleSpeaker()}
                onPressIn={revealControls}
                disabled={routingPending || !routeReady || endPending}
                accessibilityLabel={speakerOn ? "Use headset or earpiece audio" : "Use speaker audio"}
                testID="stream-toggle-speaker"
              />
              {videoActive && (
                <StreamControl
                  icon="camera-reverse"
                  label="Flip"
                  onPress={() => void flipCamera()}
                  onPressIn={revealControls}
                  accessibilityLabel="Flip camera"
                  testID="stream-flip-camera"
                />
              )}
              <Pressable
                onPress={onEndCall}
                onPressIn={revealControls}
                disabled={endPending}
                style={({ pressed }) => [styles.endCallPressable, { opacity: endPending ? 0.55 : pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] }]}
                accessibilityRole="button"
                accessibilityLabel="End call"
                testID="stream-end-call"
              >
                <LinearGradient colors={END_CALL_GRADIENT} style={styles.endCallButton}>
                  <Ionicons name="call" size={26} color="#FFFFFF" style={styles.hangupIcon} />
                </LinearGradient>
                <Text style={styles.controlLabel}>End</Text>
              </Pressable>
            </View>
            {videoActive && !cameraOn && (
              <Text style={styles.cameraOffNote}>Your camera is off. Call audio continues.</Text>
            )}
            {(cameraError || controlError || routeError || endError) && (
              <Text style={styles.controlError} accessibilityRole="alert">{endError || cameraError || controlError || routeError}</Text>
            )}
          </View>
        </Animated.View>
      )}
    </View>
  );
}

function CallVideoFallback({
  participant,
}: {
  participant: ComponentProps<typeof ParticipantView>["participant"];
}) {
  const { useCallCallingState, useCameraState } = useCallStateHooks();
  const callingState = useCallCallingState();
  const { isMute: cameraMuted } = useCameraState({ optimisticUpdates: false });
  const reconnecting = String(callingState || "").toLowerCase().includes("reconnect");
  const cameraOff = participant.isLocalParticipant ? cameraMuted : !hasVideo(participant);
  const videoPaused = hasPausedTrack(participant, "videoTrack");
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    setTimedOut(false);
    if (cameraOff || videoPaused || reconnecting) return;
    const timer = setTimeout(() => setTimedOut(true), VIDEO_WAIT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [participant.sessionId, cameraOff, videoPaused, reconnecting]);

  const message = reconnecting
    ? "Reconnecting…"
    : cameraOff
      ? participant.isLocalParticipant ? "Camera off" : "Remote camera off"
      : videoPaused
        ? "Video paused"
        : timedOut
          ? participant.isLocalParticipant ? "Camera unavailable" : "Remote video unavailable"
          : participant.isLocalParticipant ? "Connecting camera…" : "Connecting video…";

  return (
    <View style={styles.videoFallback}>
      <Ionicons name={cameraOff || timedOut ? "videocam-off-outline" : "videocam-outline"} size={26} color="#FFFFFF" />
      <Text style={styles.videoFallbackText} accessibilityRole="text">{message}</Text>
    </View>
  );
}

function StreamControl({
  icon,
  label,
  active,
  onPress,
  onPressIn,
  disabled = false,
  accessibilityLabel,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
  onPressIn: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      disabled={disabled}
      style={({ pressed }) => [styles.controlButton, { opacity: disabled ? 0.52 : pressed ? 0.86 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] }]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      <View style={[styles.controlIcon, active && styles.controlActive]}>
        <Ionicons name={icon} size={21} color="#FFFFFF" />
      </View>
      <Text style={styles.controlLabel}>{label}</Text>
    </Pressable>
  );
}

function QuickAccess({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.quickButton, { opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
    >
      <View style={styles.quickIcon}>
        <Ionicons name={icon} size={19} color="#FFFFFF" />
      </View>
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: "hidden", backgroundColor: designTokens.color.callScrim },
  participantFill: { flex: 1 },
  connecting: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 28 },
  connectingText: { color: "#FFFFFF", fontSize: 15, fontFamily: "Inter_500Medium" },
  connectionGlyph: { width: 62, height: 62, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  connectionError: { color: "#FFFFFF", fontSize: 15, lineHeight: 22, fontFamily: "Inter_400Regular", textAlign: "center" },
  retryButton: { minHeight: 48, minWidth: 132, paddingHorizontal: 24, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  retryButtonText: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_600SemiBold" },
  retryButtonDisabled: { opacity: 0.55 },
  compactStage: { flex: 1, overflow: "hidden", backgroundColor: designTokens.color.callScrim },
  compactWaiting: { flex: 1, alignItems: "center", justifyContent: "center" },
  compactInitials: { color: "#FFFFFF", fontSize: 24, fontFamily: "Sora_700Bold" },
  remoteStage: { ...StyleSheet.absoluteFillObject, overflow: "hidden", backgroundColor: designTokens.color.callScrim },
  waitingStage: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", paddingHorizontal: 36, gap: 10 },
  waitingAvatar: { width: 112, height: 112, borderRadius: 36, backgroundColor: "rgba(255,255,255,.14)", alignItems: "center", justifyContent: "center", marginBottom: 8 },
  waitingInitials: { color: "#FFFFFF", fontSize: 35, fontFamily: "Sora_700Bold" },
  waitingTitle: { color: "#FFFFFF", fontSize: 22, lineHeight: 29, fontFamily: "Sora_700Bold", textAlign: "center" },
  waitingSubtitle: { color: "rgba(255,255,255,.78)", fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  voiceCallLabel: { color: "rgba(255,255,255,.72)", fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 8 },
  selfView: { position: "absolute", zIndex: 4, width: 112, height: 156, borderRadius: 18, overflow: "hidden", backgroundColor: "#3A2931", borderWidth: 1.5, borderColor: "rgba(255,255,255,.72)", ...elevatedShadow },
  selfPlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  selfInitials: { color: "#FFFFFF", fontSize: 18, fontFamily: "Sora_600SemiBold" },
  videoFallback: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
    backgroundColor: designTokens.color.callScrim,
  },
  videoFallbackText: {
    color: "#FFFFFF",
    fontSize: 11,
    textAlign: "center",
    fontFamily: "Inter_500Medium",
  },
  selfLabel: { position: "absolute", bottom: 7, left: 7, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: "rgba(30,12,22,.68)" },
  selfLabelText: { color: "#FFFFFF", fontSize: 10, fontFamily: "Inter_600SemiBold" },
  selfMuteBadge: { position: "absolute", top: 6, right: 6, padding: 4, borderRadius: 12, backgroundColor: designTokens.color.callScrim },
  topScrim: { position: "absolute", top: 0, left: 0, right: 0, height: 220 },
  bottomScrim: { position: "absolute", bottom: 0, left: 0, right: 0, height: 370 },
  topBar: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  identityPill: { minHeight: 54, flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, backgroundColor: "rgba(46,31,40,.78)" },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  identityText: { minWidth: 0, flex: 1 },
  identityTitle: { color: "#FFFFFF", fontSize: 14, fontFamily: "Sora_600SemiBold" },
  identityMeta: { color: "rgba(255,255,255,.76)", fontSize: 10, marginTop: 2, fontFamily: "Inter_500Medium" },
  topCaseButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(46,31,40,.78)" },
  bottomStack: { position: "absolute", left: 14, right: 14, gap: 12 },
  quickAccess: { flexDirection: "row", justifyContent: "center", gap: 8 },
  quickButton: { width: 62, minHeight: 62, alignItems: "center", justifyContent: "center", gap: 3 },
  quickIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,.15)" },
  quickLabel: { color: "#FFFFFF", fontSize: 10, fontFamily: "Inter_500Medium" },
  mainControls: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4 },
  controlButton: { width: 50, minHeight: 68, alignItems: "center", justifyContent: "center", gap: 4 },
  controlIcon: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,.17)" },
  controlActive: { backgroundColor: "rgba(240,101,74,.84)" },
  controlLabel: { color: "#FFFFFF", fontSize: 9, fontFamily: "Inter_600SemiBold" },
  endCallPressable: { width: 68, minHeight: 86, alignItems: "center", justifyContent: "center", gap: 4 },
  endCallButton: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center" },
  hangupIcon: { transform: [{ rotate: "135deg" }] },
  cameraOffNote: { color: "rgba(255,255,255,.88)", fontSize: 11, lineHeight: 15, textAlign: "center", fontFamily: "Inter_500Medium", paddingHorizontal: 8 },
  controlError: { color: "#FFFFFF", fontSize: 11, lineHeight: 15, textAlign: "center", fontFamily: "Inter_500Medium", paddingHorizontal: 8 },
});