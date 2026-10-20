import { useEffect, useRef, useState } from "react";
import {
  CallingState,
  ParticipantView,
  SpeakerLayout,
  StreamCall,
  StreamVideo,
  StreamVideoClient,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import { Mic, MicOff, Video, VideoOff } from "lucide-react";

export type StreamCallCredentials = {
  apiKey: string;
  token: string;
  callId: string;
  callType: string;
  userId: string;
  userName: string;
  sessionGeneration: number | string;
};

type Props = {
  credentials: StreamCallCredentials;
  voiceCall: boolean;
  onConnectionStateChange?: (state: StreamMediaState) => void;
};

export type StreamMediaState = "connecting" | "joined" | "reconnecting" | "error";
type StreamCallInstance = ReturnType<StreamVideoClient["call"]>;
// Web-only ownership barrier: a replacement cannot open devices while the
// preceding component is still joining or releasing them.
let pendingMediaRetirement: Promise<void> = Promise.resolve();

function mediaErrorMessage(error: unknown, fallback: string) {
  const name = error instanceof DOMException ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  return name === "NotAllowedError" || /permission|denied|notallowed/i.test(message)
    ? "Microphone or camera access was denied. Allow access in your browser’s site settings, then rejoin the consultation."
    : message || fallback;
}

export function StreamCallMedia({ credentials, voiceCall, onConnectionStateChange }: Props) {
  const [client, setClient] = useState<StreamVideoClient | null>(null);
  const [call, setCall] = useState<StreamCallInstance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const controlOperations = useRef(new Set<Promise<void>>());
  const mediaKey = `${credentials.userId}:${credentials.callId}:${credentials.sessionGeneration}`;
  const currentMediaKey = useRef(mediaKey);
  currentMediaKey.current = mediaKey;

  useEffect(() => {
    let cancelled = false;
    let videoClient: StreamVideoClient | null = null;
    let streamCall: StreamCallInstance | null = null;
    const previousRetirement = pendingMediaRetirement;
    let setup: Promise<void>;
    let retirement: Promise<void> | null = null;
    let failed = false;
    setError(null);
    setDeviceError(null);
    setClient(null);
    setCall(null);
    onConnectionStateChange?.("connecting");

    const retire = () => {
      if (retirement) return retirement;
      retirement = previousRetirement.then(async () => {
        await setup;
        await Promise.allSettled([...controlOperations.current]);
        // Stop local capture even if the network leave request fails.
        const deviceStops: Promise<unknown>[] = streamCall
          ? [streamCall.camera.disable(), streamCall.microphone.disable()] : [];
        const stopped = await Promise.allSettled(deviceStops);
        if (streamCall && streamCall.state.callingState !== CallingState.LEFT) {
          try { await streamCall.leave(); } catch { /* disconnect below still releases the client */ }
        }
        let disconnectError: unknown;
        try { await videoClient?.disconnectUser(); } catch (error) { disconnectError = error; }
        if (disconnectError || stopped.some((result) => result.status === "rejected")) {
          // Do not silently hand uncertain devices to a replacement call.
          throw new Error("Could not release the previous call's media. Reload this page before rejoining.");
        }
      });
      pendingMediaRetirement = retirement;
      return retirement;
    };

    const connect = async () => {
      try {
        await previousRetirement;
        if (cancelled) return;
        videoClient = new StreamVideoClient({
          apiKey: credentials.apiKey,
          user: { id: credentials.userId, name: credentials.userName },
          token: credentials.token,
        });
        streamCall = videoClient.call(credentials.callType, credentials.callId);
        // Keep voice sessions audio-only from the start. In particular, disable
        // camera before joining so there is never a transient video publication.
        if (voiceCall) await streamCall.camera.disable();
        if (cancelled) return;
        await streamCall.join({ create: false });
        if (cancelled) return;
        try {
          await streamCall.microphone.enable();
        } catch (deviceError) {
          if (!cancelled) setDeviceError(mediaErrorMessage(deviceError, "Could not enable microphone."));
        }
        if (cancelled) return;
        if (!voiceCall) {
          try { await streamCall.camera.enable(); } catch (deviceError) {
            if (!cancelled) setDeviceError(mediaErrorMessage(deviceError, "Could not enable camera."));
          }
        }
        if (cancelled) return;
        setClient(videoClient);
        setCall(streamCall);
      } catch (connectError) {
        failed = true;
        if (!cancelled) {
          setError(mediaErrorMessage(connectError, "Could not join the Stream video room."));
          onConnectionStateChange?.("error");
        }
      }
    };
    setup = connect();
    void setup.then(() => {
      if (failed || cancelled) void retire().catch(() => {});
    });

    return () => {
      cancelled = true;
      void retire().catch(() => {});
    };
  }, [
    credentials.apiKey,
    credentials.token,
    credentials.callId,
    credentials.callType,
    credentials.userId,
    credentials.userName,
    credentials.sessionGeneration,
    voiceCall,
    onConnectionStateChange,
  ]);

  if (error) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-neutral-950 px-6 text-white">
        <div className="max-w-sm text-center">
          <VideoOff className="mx-auto mb-3 h-9 w-9 text-red-400" />
          <p className="font-medium">Unable to join the secure Stream room</p>
          <p className="mt-2 text-sm text-white/70">{error}</p>
        </div>
      </div>
    );
  }

  if (!client || !call) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-neutral-950 text-white">
        <div className="text-center">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-white/30 border-t-white" />
          <p className="text-sm text-white/75">Connecting to secure video room…</p>
        </div>
      </div>
    );
  }

  return (
    <StreamVideo client={client}>
      <StreamCall call={call}>
        <StreamCallSurface
          voiceCall={voiceCall}
          localDisplayName={credentials.userName}
          deviceError={deviceError}
          onConnectionStateChange={onConnectionStateChange}
          runControl={(operation) => {
            setDeviceError(null);
            const work = operation();
            controlOperations.current.add(work);
            return work.finally(() => controlOperations.current.delete(work));
          }}
          onControlError={(toggleError, fallback) => {
            if (currentMediaKey.current === mediaKey) setDeviceError(mediaErrorMessage(toggleError, fallback));
          }}
        />
      </StreamCall>
    </StreamVideo>
  );
}

function StreamCallSurface({
  voiceCall,
  localDisplayName,
  onControlError,
  deviceError,
  runControl,
  onConnectionStateChange,
}: {
  voiceCall: boolean;
  localDisplayName: string;
  onControlError: (error: unknown, fallback: string) => void;
  deviceError: string | null;
  runControl: (operation: () => Promise<void>) => Promise<void>;
  onConnectionStateChange?: Props["onConnectionStateChange"];
}) {
  const {
    useCameraState,
    useLocalParticipant,
    useMicrophoneState,
    useRemoteParticipants,
    useCallCallingState,
  } = useCallStateHooks();
  const localParticipant = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();
  const microphoneState = useMicrophoneState({ optimisticUpdates: false });
  const cameraState = useCameraState({ optimisticUpdates: false });
  const callingState = useCallCallingState();
  useEffect(() => {
    onConnectionStateChange?.(callingState === CallingState.JOINED ? "joined"
      : callingState === CallingState.RECONNECTING || callingState === CallingState.RECONNECTING_FAILED
        ? "reconnecting" : "connecting");
  }, [callingState, onConnectionStateChange]);
  const [controlsVisible, setControlsVisible] = useState(true);
  const microphoneToggleInFlight = useRef(false);
  const cameraToggleInFlight = useRef(false);

  useEffect(() => {
    if (!controlsVisible) return;
    const timer = window.setTimeout(() => setControlsVisible(false), 3500);
    return () => window.clearTimeout(timer);
  }, [controlsVisible]);

  const toggleMicrophone = async () => {
    if (microphoneState.isTogglePending || microphoneToggleInFlight.current) return;
    microphoneToggleInFlight.current = true;
    try {
      await runControl(() => microphoneState.microphone.toggle());
    } catch (toggleError) {
      onControlError(toggleError, "Could not change microphone state.");
    } finally {
      microphoneToggleInFlight.current = false;
    }
  };

  const toggleCamera = async () => {
    if (cameraState.isTogglePending || cameraToggleInFlight.current) return;
    cameraToggleInFlight.current = true;
    try {
      await runControl(() => cameraState.camera.toggle());
    } catch (toggleError) {
      onControlError(toggleError, "Could not change camera state.");
    } finally {
      cameraToggleInFlight.current = false;
    }
  };

  const participants = [
    ...remoteParticipants.map((participant) => ({
      participant,
      key: `remote-${participant.sessionId}`,
      label: participant.name || participant.userId,
      mirror: false,
    })),
    ...(localParticipant ? [{
      participant: localParticipant,
      key: `local-${localParticipant.sessionId}`,
      label: localParticipant.name || localDisplayName || localParticipant.userId,
      mirror: true,
    }] : []),
  ];

  return (
    <div
      className="absolute inset-0 flex flex-col bg-neutral-950"
      onPointerMove={() => setControlsVisible(true)}
      onTouchStart={() => setControlsVisible(true)}
    >
      {microphoneState.isMute && (
        <div className="absolute left-4 top-4 z-20 inline-flex items-center gap-2 rounded-full bg-[#3A2530]/90 px-3 py-1.5 text-xs font-semibold text-white">
          <MicOff className="h-3.5 w-3.5 text-red-300" />
          Microphone muted
        </div>
      )}
      {deviceError && (
        <p role="status" className="absolute left-4 right-4 top-16 z-20 rounded-lg bg-black/80 px-3 py-2 text-sm text-white">
          {deviceError}
        </p>
      )}
      {voiceCall ? (
        <div className="min-h-0 flex-1">
          <SpeakerLayout participantsBarPosition="bottom" />
        </div>
      ) : (
        <div className="pf-web-stream-call__stage" aria-label="Consultation participants">
          {participants.map(({ participant, key, label, mirror }) => (
            <div className="pf-web-stream-call__tile" key={key}>
              <ParticipantView
                participant={participant}
                ParticipantViewUI={null}
                className="pf-web-stream-call__participant"
                mirror={mirror}
              />
              <div className="pf-web-stream-call__namebar" title={label}>{label}</div>
            </div>
          ))}
        </div>
      )}
      <div
        aria-hidden={!controlsVisible}
        onFocusCapture={() => setControlsVisible(true)}
        className={`flex shrink-0 items-center justify-center gap-3 bg-black/70 px-3 py-2 transition-opacity duration-300 ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <button
          type="button"
          onClick={() => void toggleMicrophone()}
          disabled={!microphoneState.hasBrowserPermission || microphoneState.isTogglePending}
          tabIndex={controlsVisible ? 0 : -1}
          aria-label={microphoneState.isMute ? "Enable microphone" : "Mute microphone"}
          aria-pressed={!microphoneState.isMute}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {microphoneState.isMute ? <MicOff className="h-5 w-5 text-red-300" /> : <Mic className="h-5 w-5" />}
        </button>
        {!voiceCall && (
          <button
            type="button"
            onClick={() => void toggleCamera()}
            disabled={!cameraState.hasBrowserPermission || cameraState.isTogglePending}
            tabIndex={controlsVisible ? 0 : -1}
            aria-label={cameraState.isMute ? "Turn camera on" : "Turn camera off"}
            aria-pressed={!cameraState.isMute}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cameraState.isMute ? <VideoOff className="h-5 w-5 text-red-300" /> : <Video className="h-5 w-5" />}
          </button>
        )}
      </div>
    </div>
  );
}