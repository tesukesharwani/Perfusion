import { useRef, useState } from "react";
import { Phone, PhoneOff, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import type { CallEvent } from "@/hooks/use-call-events";
import { getCallbackInstallationId } from "@/lib/callback-device";

interface Props {
  callEvent: CallEvent | null;
  onDismiss: () => void;
  canCompleteAction: () => boolean;
}

export function IncomingCallOverlay({ callEvent, onDismiss, canCompleteAction }: Props) {
  const [, navigate] = useLocation();
  const [pending, setPending] = useState(false);
  const actionInFlight = useRef(false);
  const { toast } = useToast();

  if (!callEvent) return null;

  // Close the OS push notification for this call (if still showing)
  const dismissNotification = (bookingId: string, sessionGeneration: string) => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then((reg) => {
      reg.getNotifications({ tag: `call-${bookingId}` }).then((notifs) => {
        notifs.forEach((n) => {
          if (n.data?.sessionGeneration === sessionGeneration) n.close();
        });
      });
    }).catch(() => {});
  };

  const handleAccept = async () => {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setPending(true);
    try {
      const sessionGeneration = callEvent.sessionGeneration;
      if (!sessionGeneration) throw new Error("The call session has changed. Please wait for the latest call alert.");
      const result = await apiRequest("POST", `/api/call/accept/${encodeURIComponent(callEvent.bookingId)}`, {
        sessionGeneration,
        installationId: getCallbackInstallationId(),
      });
      const data = await result.json().catch(() => ({}));
      if (!canCompleteAction()) return;
      if (data?.sessionGeneration && data.sessionGeneration !== sessionGeneration) {
        throw new Error("The call session has changed");
      }
      dismissNotification(callEvent.bookingId, sessionGeneration);
      onDismiss();
      // callerRole tells us who called; recipient is the opposite role
      const returnTo = callEvent.callerRole === "provider" ? "/user/orders" : "/provider/bookings";
      const mediaRoomUrl = data?.videoRoomUrl || callEvent.videoRoomUrl || "";
      // The page resolves a booking before fetching generation-specific media credentials.
      // A temporary Stream session URL is not a booking lookup link.
      const roomUrl = data?.mediaProvider === "stream" || mediaRoomUrl.startsWith("stream://default/")
        ? `stream://booking/${callEvent.bookingId}`
        : mediaRoomUrl;
      // accepted=true tells video-room to skip precall and go straight to connected
      const voiceParam = callEvent.callType === "voice" ? "&voice=true" : "";
      const acceptedGeneration = data?.sessionGeneration || sessionGeneration;
      navigate(`/video/${encodeURIComponent(roomUrl)}?returnTo=${returnTo}&accepted=true${voiceParam}&sessionGeneration=${encodeURIComponent(acceptedGeneration)}`);
    } catch (err: any) {
      if (!canCompleteAction()) return;
      const msg = err?.message || "";
      if (msg.includes("404") || msg.includes("No active call")) {
        toast({
          title: "Call already ended",
          description: "The caller cancelled or the call timed out before you could answer.",
          variant: "destructive",
        });
        onDismiss();
      } else {
        if (msg.includes("409") || msg.includes("CALL_ALREADY_HANDLED") || msg.toLowerCase().includes("answered on another device")) {
          toast({ title: "Answered on another device", description: "This consultation was answered in another Perfusion session." });
          onDismiss();
          return;
        }
        toast({
          title: "Could not accept call",
          description: "Please check your connection and try again.",
          variant: "destructive",
        });
      }
    } finally {
      actionInFlight.current = false;
      setPending(false);
    }
  };

  const handleDecline = async () => {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setPending(true);
    try {
      if (!callEvent.sessionGeneration) throw new Error("The call session has changed");
      await apiRequest("POST", `/api/call/decline/${encodeURIComponent(callEvent.bookingId)}`, {
        sessionGeneration: callEvent.sessionGeneration,
        installationId: getCallbackInstallationId(),
      });
      if (!canCompleteAction()) return;
      dismissNotification(callEvent.bookingId, callEvent.sessionGeneration);
      onDismiss();
    } catch {
      if (!canCompleteAction()) return;
      // A lost response may follow a committed decline. Read, never repeat the
      // mutation automatically, and never join a call accepted by another device.
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(`/api/call/status/${encodeURIComponent(callEvent.bookingId)}`, {
          credentials: "include", cache: "no-store", signal: controller.signal,
        });
        const current = response.ok ? await response.json() : null;
        if (!canCompleteAction()) return;
        const replaced = typeof current?.sessionGeneration === "string" &&
          current.sessionGeneration !== callEvent.sessionGeneration;
        const finished = current?.sessionGeneration === callEvent.sessionGeneration &&
          ["accepted", "declined", "cancelled", "timeout", "ended"].includes(current?.status);
        if (current?.status === "none" || replaced || finished) {
          if (callEvent.sessionGeneration) dismissNotification(callEvent.bookingId, callEvent.sessionGeneration);
          onDismiss();
          return;
        }
      } catch {
        // Failed verification must not turn into a successful local decline.
      } finally {
        window.clearTimeout(timeout);
      }
      if (canCompleteAction()) toast({
        title: "Could not decline call",
        description: "Please check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      actionInFlight.current = false;
      setPending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#2E2220]/60 p-4 backdrop-blur-[3px]">
      <section role="dialog" aria-modal="true" aria-label="Incoming consultation call" className="w-full max-w-[420px] rounded-[28px] bg-[linear-gradient(160deg,#5C2039,#7A2E4D_48%,#C94B33)] px-8 pb-8 pt-10 text-center text-white shadow-[0_16px_36px_-12px_rgba(58,25,20,.42)]">
        <div className="relative mx-auto mb-6 grid h-[104px] w-[104px] place-items-center rounded-full border-[3px] border-white/40 bg-white/20">
          <span className="absolute inset-0 animate-ping rounded-full border-2 border-white/35" />
          <Stethoscope className="h-11 w-11" />
        </div>
        <h2 className="text-[22px] font-extrabold leading-tight">{callEvent.callerName || "Perfusion clinical team"}</h2>
        <p className="mt-2 text-sm text-white/85">{callEvent.hospitalName || callEvent.subtitle || "Consultation request"}</p>
        <p className="mt-1 text-sm text-white/85">Calling about {callEvent.patientName || "your consultation"}</p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-[13px] font-bold">
          {callEvent.callType === "voice" ? <Phone className="h-4 w-4" /> : <Stethoscope className="h-4 w-4" />}
          {callEvent.callType === "voice" ? "Voice consultation" : "Video consultation"}
        </div>
        <div className="mt-8 flex justify-center gap-14">
          {/* Decline */}
          <div className="flex flex-col items-center gap-2">
            <Button
              size="icon"
              onClick={handleDecline}
              disabled={pending}
              className="h-16 w-16 rounded-full bg-[#3A2530] text-white shadow-lg hover:bg-[#2b1d25]"
              data-testid="button-decline-call"
            >
              <PhoneOff className="h-7 w-7 text-white" />
            </Button>
            <span className="text-sm text-white/70">Decline</span>
          </div>

          {/* Accept */}
          <div className="flex flex-col items-center gap-2">
            <Button
              size="icon"
              onClick={handleAccept}
              disabled={pending}
              className="h-16 w-16 rounded-full bg-gradient-to-br from-[#3CC583] to-[#1FA971] text-white shadow-lg hover:brightness-105"
              data-testid="button-accept-call"
            >
              <Phone className="h-7 w-7 text-white" />
            </Button>
            <span className="text-sm text-white/70">Accept</span>
          </div>
        </div>
        <p className="mt-6 text-xs text-white/70">For reliable call alerts, install the Perfusion app.</p>
      </section>
    </div>
  );
}
