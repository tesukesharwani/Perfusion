import { useEffect, useRef, useState } from "react";
import {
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
};

function mediaErrorMessage(error: unknown, fallback: string) {
  const name = error instanceof DOMException ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  return name === "NotAllowedError" || /permission|denied|notallowed/i.test(message)
    ? "Microphone or camera access was denied. Allow access in your browser’s site settings, then rejoin the consultation."
    : message || fallback;
}

export function StreamCallMedia({ credentials, voiceCall }: Props) {
  const [client, setClient] = useState<StreamVideoClient | null>(null);
  const [call, setCall] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let videoClient: StreamVideoClient | null = null;
    let streamCall: any = null;
    setError(null);
    setClient(null);
    setCall(null);

    const connect = async () => {
      try {
        videoClient = new StreamVideoClient({
          apiKey: credentials.apiKey,
          user: { id: credentials.userId, name: credentials.userName },
          token: credentials.token,
        });
        streamCall = videoClient.call(credentials.callType, credentials.callId);
        // Keep voice sessions audio-only from the start. In particular, disable
        // camera before joining so there is never a transient video publication.
        if (voiceCall) await streamCall.camera.disable();
        await streamCall.join({ create: false });
        if (!voiceCall) await streamCall.camera.enable();
        await streamCall.microphone.enable();
        if (cancelled) {
          await streamCall.leave();
          await videoClient.disconnectUser();
          return;
        }
        setClient(videoClient);
        setCall(streamCall);
      } catch (connectError) {
        if (!cancelled) {
          setError(mediaErrorMessage(connectError, "Could not join the Stream video room."));
        }
        if (streamCall) {
          try { await streamCall.leave(); } catch {}
        }
        if (videoClient) {
          try { await videoClient.disconnectUser(); } catch {}
        }
      }
    };
    void connect();

    return () => {
      cancelled = true;
      if (streamCall) void streamCall.leave().catch(() => {});
      if (videoClient) void videoClient.disconnectUser().catch(() => {});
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
          onControlError={(toggleError, fallback) => setError(mediaErrorMessage(toggleError, fallback))}
        />
      </StreamCall>
    </StreamVideo>
  );
}

function StreamCallSurface({
  voiceCall,
  localDisplayName,
  onControlError,
}: {
  voiceCall: boolean;
  localDisplayName: string;
  onControlError: (error: unknown, fallback: string) => void;
}) {
  const {
    useCameraState,
    useLocalParticipant,
    useMicrophoneState,
    useRemoteParticipants,
  } = useCallStateHooks();
  const localParticipant = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();
  const microphoneState = useMicrophoneState({ optimisticUpdates: false });
  const cameraState = useCameraState({ optimisticUpdates: false });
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
      await microphoneState.microphone.toggle();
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
      await cameraState.camera.toggle();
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