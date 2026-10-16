const CONSULTATION_BOOKING_DRAFT_PREFIX = "perfusion:web:consultation-booking-draft:v1:";

function getSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function getConsultationBookingDraftKey(
  userId: string | undefined,
  consultantId: string | undefined,
  parentBookingId: string | null,
): string | null {
  if (!userId || !consultantId) return null;
  return `${CONSULTATION_BOOKING_DRAFT_PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(consultantId)}:${encodeURIComponent(parentBookingId || "new")}`;
}

export function readConsultationBookingDraft(key: string): unknown {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const value = storage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore unavailable or restricted browser storage.
    }
    return null;
  }
}

export function writeConsultationBookingDraft(key: string, draft: unknown): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(draft));
  } catch {
    // Keep the booking form usable if browser storage is unavailable.
  }
}

export function removeConsultationBookingDraft(key: string | null): void {
  if (!key) return;
  const storage = getSessionStorage();
  try {
    storage?.removeItem(key);
  } catch {
    // Keep the booking form usable if browser storage is unavailable.
  }
}

export function clearConsultationBookingDrafts(): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith(CONSULTATION_BOOKING_DRAFT_PREFIX)) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Keep the consultation page usable if browser storage is unavailable.
  }
}
