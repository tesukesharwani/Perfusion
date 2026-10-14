export interface ConsultationCallLifecycle {
  status: string;
  consultationLifecycleAvailable?: boolean;
}

export function consultationCallsAvailable(booking: ConsultationCallLifecycle): boolean {
  return booking.consultationLifecycleAvailable !== false && booking.status.toLowerCase() === "ongoing";
}

export function consultationCallReason(booking: ConsultationCallLifecycle): string {
  if (booking.consultationLifecycleAvailable === false) return "Consultation schedule is unavailable.";
  switch (booking.status.toLowerCase()) {
    case "ongoing": return "Consultation is ongoing.";
    case "paused": return "Consultation is paused. Resume it to enable calls.";
    case "scheduled": return "Calls become available at the scheduled consultation start.";
    case "completed": return "Consultation has completed; its call window is closed.";
    case "cancelled": return "Consultation is cancelled.";
    default: return "Consultation status is being refreshed.";
  }
}
