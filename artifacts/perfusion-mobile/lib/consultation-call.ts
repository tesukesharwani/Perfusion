import { apiFetch } from "@/hooks/useApi";
import { safeApiErrorMessage } from "@/lib/safe-api-error";

export function logCallDiagnostic(stage: string, details: Record<string, unknown>) {
  if (__DEV__) {
    console.debug("[ConsultationCall]", {
      stage,
      deviceTimestamp: new Date().toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...details,
    });
  }
}

export async function ringConsultation(
  context: { bookingId: string; callerId?: string; appointmentSlot?: string | null; status?: string; eligible?: boolean },
  callType: "voice" | "video",
): Promise<{ session: { sessionGeneration: string } }> {
  logCallDiagnostic("ring_request", {
    ...context, callType,
    streamConnectionState: "server provisions call; client connects only after acceptance",
  });
  try {
    const response = await apiFetch(`/api/call/ring/${encodeURIComponent(context.bookingId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callType }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = safeApiErrorMessage(body?.error || body?.reason, "Could not start the call. Check your connection and try again.");
      logCallDiagnostic("ring_rejected", {
        bookingId: context.bookingId, httpStatus: response.status, code: body?.code,
        status: body?.status, windowStart: body?.windowStart, windowEnd: body?.windowEnd, message,
      });
      throw new Error(message);
    }
    if (typeof body?.session?.sessionGeneration !== "string" || !body.session.sessionGeneration) {
      throw new Error("The call service returned an incomplete response. Check this consultation before calling again.");
    }
    logCallDiagnostic("ring_created", {
      bookingId: context.bookingId,
      callId: body.session.sessionGeneration,
      mediaProvider: body.session.mediaProvider,
      status: body.session.status,
    });
    return body;
  } catch (error) {
    const message = safeApiErrorMessage(error instanceof Error ? error.message : null, "Could not reach the call service. Check your connection and try again.");
    logCallDiagnostic("ring_failed", { bookingId: context.bookingId, message });
    throw new Error(message);
  }
}