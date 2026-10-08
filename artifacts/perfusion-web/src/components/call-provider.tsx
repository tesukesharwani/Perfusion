import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useCallEvents, type CallEvent } from "@/hooks/use-call-events";
import { IncomingCallOverlay } from "./incoming-call-overlay";
import { subscribeToPush, getNotificationPermission, isPushSupported } from "@/lib/push-subscription";
import { Bell, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";

const LEASE_KEY = "perfusion-provider-ring-leader";
const CHANNEL = "perfusion-provider-call-coordination";
const ALERTS_SENTENCE = "For reliable call alerts, install the Perfusion app.";

function freshTabId() {
  // New tabs can inherit the opener's sessionStorage; never reuse its leader ID.
  try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random()}`; }
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const clinicalEmbed = window.name === "perfusion-clinical-workspace";
  const [incomingCall, setIncomingCall] = useState<CallEvent | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermission | "unsupported">("default");
  const tabId = useRef(freshTabId());
  const leader = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const oscillator = useRef<OscillatorNode | null>(null);
  const gain = useRef<GainNode | null>(null);
  const ringtoneTimer = useRef<number | null>(null);
  const handled = useRef(new Set<string>());
  const validating = useRef(new Set<string>());
  const callRef = useRef<CallEvent | null>(null);
  const titleRef = useRef(document.title);
  const flashTimer = useRef<number | null>(null);
  const notificationRef = useRef<Notification | null>(null);

  const stopRinging = useCallback(() => {
    if (oscillator.current) {
      try { oscillator.current.stop(); } catch { /* already stopped */ }
      oscillator.current.disconnect();
      oscillator.current = null;
    }
    if (gain.current) { gain.current.disconnect(); gain.current = null; }
    if (ringtoneTimer.current !== null) window.clearInterval(ringtoneTimer.current);
    ringtoneTimer.current = null;
    if (flashTimer.current !== null) window.clearInterval(flashTimer.current);
    flashTimer.current = null;
    document.title = titleRef.current;
    notificationRef.current?.close();
    notificationRef.current = null;
  }, []);

  const clearCall = useCallback((broadcast = false) => {
    const current = callRef.current;
    if (current) handled.current.add(`${current.bookingId}:${current.sessionGeneration || ""}`);
    callRef.current = null;
    setIncomingCall(null);
    stopRinging();
    if (broadcast && current) {
      const message = { type: "handled", bookingId: current.bookingId, sessionGeneration: current.sessionGeneration };
      channel.current?.postMessage(message);
      try { localStorage.setItem("perfusion-call-handled", JSON.stringify({ ...message, at: Date.now() })); } catch { /* storage unavailable */ }
    }
  }, [stopRinging]);

  const startRinging = useCallback((event: CallEvent) => {
    if (!leader.current) return;
    if (alertsEnabled && !oscillator.current) {
      try {
        const ctx = audio.current || new AudioContext();
        audio.current = ctx;
        if (ctx.state === "suspended") void ctx.resume();
        const osc = ctx.createOscillator();
        const amp = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 660;
        amp.gain.value = 0.0001;
        osc.connect(amp);
        amp.connect(ctx.destination);
        const chirp = () => {
          const now = ctx.currentTime;
          amp.gain.cancelScheduledValues(now);
          amp.gain.setValueAtTime(0.0001, now);
          osc.frequency.setValueAtTime(660, now);
          amp.gain.linearRampToValueAtTime(0.12, now + 0.035);
          amp.gain.setValueAtTime(0.12, now + 0.18);
          amp.gain.linearRampToValueAtTime(0.0001, now + 0.23);
          osc.frequency.setValueAtTime(880, now + 0.31);
          amp.gain.setValueAtTime(0.0001, now + 0.31);
          amp.gain.linearRampToValueAtTime(0.11, now + 0.345);
          amp.gain.setValueAtTime(0.11, now + 0.49);
          amp.gain.linearRampToValueAtTime(0.0001, now + 0.54);
        };
        chirp();
        ringtoneTimer.current = window.setInterval(chirp, 1500);
        osc.start();
        oscillator.current = osc;
        gain.current = amp;
      } catch { /* calls still display if audio is unavailable */ }
    }

    if (flashTimer.current === null) {
      let flash = false;
      flashTimer.current = window.setInterval(() => {
        flash = !flash;
        document.title = flash ? `Incoming call — ${event.callerName || "Perfusion"}` : titleRef.current;
      }, 850);
    }
    if (!notificationRef.current && document.hidden && "Notification" in window && Notification.permission === "granted") {
      const notification = new Notification(`Incoming call — ${event.callerName || "Perfusion"}`, {
        body: `${event.subtitle || "Consultation call"} · Select to return to Perfusion`,
        tag: `call-${event.bookingId}`,
        requireInteraction: true,
      });
      notification.onclick = () => { window.focus(); notification.close(); };
      notificationRef.current = notification;
    }
  }, [alertsEnabled]);

  const handleCallEvent = useCallback((event: CallEvent) => {
    if (event.type === "incoming_call") {
      if (!event.bookingId || !event.sessionGeneration || !leader.current) return;
      const key = `${event.bookingId}:${event.sessionGeneration}`;
      if (handled.current.has(key) || validating.current.has(key)) return;
      if (callRef.current && `${callRef.current.bookingId}:${callRef.current.sessionGeneration}` === key) return;
      validating.current.add(key);
      void fetch(`/api/call/status/${encodeURIComponent(event.bookingId)}`, {
        credentials: "include",
        cache: "no-store",
      }).then(async (response) => {
        const current = response.ok ? await response.json() : null;
        if (!leader.current || current?.status !== "ringing" ||
            String(current.sessionGeneration) !== String(event.sessionGeneration)) return;
        if (handled.current.has(key)) return;
        handled.current.add(key);
        callRef.current = event;
        setIncomingCall(event);
      }).catch(() => {
        // Ignore a stale/unreachable ring. The server continues its normal timeout/escalation.
      }).finally(() => validating.current.delete(key));
      return;
    }
    if (["call_accepted", "call_declined", "call_timeout", "call_cancelled", "call_ended"].includes(event.type)) {
      if (callRef.current?.bookingId === event.bookingId &&
          callRef.current.sessionGeneration === event.sessionGeneration) clearCall(true);
      channel.current?.postMessage({ type: "handled", bookingId: event.bookingId, sessionGeneration: event.sessionGeneration });
    }
  }, [clearCall]);

  useCallEvents(handleCallEvent, undefined, { providerOnly: true, disabled: clinicalEmbed });

  useEffect(() => {
    if (clinicalEmbed || user?.role !== "provider" || !("serviceWorker" in navigator)) return;
    const onWorkerMessage = (message: MessageEvent) => {
      const payload = message.data;
      if (payload?.type === "CALL_ACTION_REJECTED") {
        const activeCall = callRef.current;
        if (activeCall && activeCall.bookingId === payload.bookingId &&
            activeCall.sessionGeneration === payload.sessionGeneration) clearCall(true);
        return;
      }
      if (payload?.type !== "INCOMING_CALL" || !payload.sessionGeneration) return;
      handleCallEvent({
        type: "incoming_call",
        bookingId: payload.bookingId,
        sessionGeneration: payload.sessionGeneration,
        callerName: payload.callerName,
        callerRole: payload.callerRole,
        videoRoomUrl: payload.videoRoomUrl,
        mediaProvider: payload.mediaProvider,
        serviceName: payload.serviceName,
        subtitle: payload.subtitle,
        hospitalName: payload.hospitalName,
        patientName: payload.patientName,
        callType: payload.callType,
      });
    };
    navigator.serviceWorker.addEventListener("message", onWorkerMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onWorkerMessage);
  }, [user?.role, handleCallEvent, clearCall]);

  useEffect(() => {
    if (incomingCall && leader.current) startRinging(incomingCall);
    else stopRinging();
  }, [alertsEnabled, permissionStatus, incomingCall, startRinging, stopRinging]);

  useEffect(() => {
    if (clinicalEmbed || !isAuthenticated || user?.role !== "provider") return;
    let active = true;
    const tab = tabId.current;
    const useWebLocks = typeof navigator !== "undefined" && "locks" in navigator;
    let lockPending = false;
    let releaseLock: (() => void) | null = null;
    const claim = () => {
      if (!active) return;
      if (useWebLocks) {
        if (lockPending) return;
        lockPending = true;
        let release!: () => void;
        const hold = new Promise<void>((resolve) => { release = resolve; });
        releaseLock = release;
        void navigator.locks.request(LEASE_KEY, { mode: "exclusive", ifAvailable: true }, async (lock) => {
          if (!active || !lock) return;
          leader.current = true;
          await hold;
          leader.current = false;
        }).catch(() => {
          leader.current = false;
        }).finally(() => { lockPending = false; });
        return;
      }
      const now = Date.now();
      let elected = false;
      try {
        const lease = JSON.parse(localStorage.getItem(LEASE_KEY) || "null") as { id: string; expires: number } | null;
        if (!lease || lease.expires < now || lease.id === tab) {
          localStorage.setItem(LEASE_KEY, JSON.stringify({ id: tab, expires: now + 6000 }));
          elected = true;
        }
      } catch { elected = true; }
      if (leader.current && !elected) clearCall(false);
      leader.current = elected;
    };
    claim();
    const timer = window.setInterval(claim, 2000);
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.onmessage = (event) => {
        if (event.data?.type === "handled" &&
            callRef.current?.bookingId === event.data.bookingId &&
            callRef.current?.sessionGeneration === event.data.sessionGeneration) clearCall(false);
      };
    } else {
      const storageListener = (event: StorageEvent) => {
        if (event.key === "perfusion-call-handled" && event.newValue) {
          try {
            const data = JSON.parse(event.newValue);
            const activeCall = callRef.current;
            if (activeCall && activeCall.bookingId === data.bookingId &&
                activeCall.sessionGeneration === data.sessionGeneration) clearCall(false);
          } catch { /* ignore malformed broadcast */ }
        }
      };
      window.addEventListener("storage", storageListener);
      return () => {
        active = false;
        window.clearInterval(timer);
        if (leader.current) {
          releaseLock?.();
          try {
            const lease = JSON.parse(localStorage.getItem(LEASE_KEY) || "null");
            if (lease?.id === tab) localStorage.removeItem(LEASE_KEY);
          } catch { /* storage unavailable */ }
        }
        window.removeEventListener("storage", storageListener);
        clearCall(false);
      };
    }
    return () => {
      active = false;
      window.clearInterval(timer);
      releaseLock?.();
      if (leader.current) {
        try {
          const lease = JSON.parse(localStorage.getItem(LEASE_KEY) || "null");
          if (lease?.id === tab) localStorage.removeItem(LEASE_KEY);
        } catch { /* storage unavailable */ }
      }
      channel.current?.close();
      channel.current = null;
      clearCall(false);
    };
  }, [isAuthenticated, user?.role, clearCall]);

  useEffect(() => {
    if (clinicalEmbed || !isAuthenticated || user?.role !== "provider") return;
    setPermissionStatus(getNotificationPermission());
  }, [isAuthenticated, user?.role]);

  const enableAlerts = async () => {
    setAlertsEnabled(true);
    try {
      const ctx = audio.current || new AudioContext();
      audio.current = ctx;
      if (ctx.state === "suspended") await ctx.resume();
      const silent = ctx.createOscillator();
      const volume = ctx.createGain();
      volume.gain.value = 0;
      silent.connect(volume); volume.connect(ctx.destination); silent.start(); silent.stop(ctx.currentTime + 0.01);
    } catch { /* retain visible web alerts */ }
    if ("Notification" in window) {
      try { await Notification.requestPermission(); } catch { /* report current state below */ }
    }
    setPermissionStatus(getNotificationPermission());
    if (isPushSupported() && getNotificationPermission() === "granted") void subscribeToPush();
  };

  // Seeker sessions never mount call infrastructure or call-related controls.
  if (user?.role === "care_seeker") return <>{children}</>;
  if (clinicalEmbed || user?.role !== "provider") return <>{children}</>;

  return (
    <>
      {children}
      {isAuthenticated && !alertsEnabled && (
        <div data-perfusion-call-alerts className="fixed bottom-4 left-1/2 z-[120] flex w-[min(720px,calc(100vw-24px))] -translate-x-1/2 items-center gap-3 rounded-2xl border border-[#F7CFC5] bg-[#FDE6E0] p-4 text-[#2E2220] shadow-[0_16px_36px_-12px_rgba(58,25,20,.28)]">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-[#C94B33]"><Bell className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-bold">Enable call alerts</p>
            <p className="text-xs leading-5 text-[#8C7A75]">{ALERTS_SENTENCE}</p>
            <p className="text-[11px] text-[#8C7A75]">Browser alerts cannot ring while this device is asleep or offline.</p>
          </div>
          <Button onClick={enableAlerts} className="shrink-0 rounded-full bg-gradient-to-r from-[#F0654A] to-[#7A2E4D] text-white hover:opacity-90"><BellRing className="mr-2 h-4 w-4" />Enable</Button>
        </div>
      )}
      {alertsEnabled && permissionStatus === "denied" && (
        <div className="fixed bottom-4 left-1/2 z-[120] -translate-x-1/2 rounded-xl border bg-card px-4 py-3 text-sm shadow-lg" role="status">
          Browser notifications are blocked. Incoming calls will still appear in this tab. {ALERTS_SENTENCE}
        </div>
      )}
      {alertsEnabled && permissionStatus !== "granted" && permissionStatus !== "denied" && (
        <div className="fixed bottom-4 left-1/2 z-[120] -translate-x-1/2 rounded-xl border bg-card px-4 py-3 text-sm shadow-lg" role="status">
          Browser notifications are unavailable or not enabled. Incoming calls will still appear in this tab. {ALERTS_SENTENCE}
        </div>
      )}
      {incomingCall && (
        <IncomingCallOverlay callEvent={incomingCall} onDismiss={() => clearCall(true)} />
      )}
    </>
  );
}
