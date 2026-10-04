import { type Booking, formatTime } from "./mobile-models";

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 19_800_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function clockLabel(value?: string | null) {
  const clock = value?.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!clock) return null;
  let hour = Number(clock[1]);
  const minute = Number(clock[2]);
  if (minute > 59 || hour > (clock[3] ? 12 : 23) || (clock[3] && hour < 1)) return null;
  if (clock[3]) hour = hour % 12 + (clock[3].toUpperCase() === "PM" ? 12 : 0);
  return `${hour % 12 || 12}:${clock[2]} ${hour >= 12 ? "PM" : "AM"}`;
}

function savedSchedule(value?: string | null): { day: number; time: string | null } | null {
  const start = value?.trim().split(/[–—]|\s+-\s+/, 1)[0].trim();
  if (!start || /emergency|immediate/i.test(start)) return null;

  // Explicit-offset timestamps must be converted to the consultation timezone.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(start)) {
    const instant = new Date(start);
    if (Number.isNaN(instant.getTime())) return null;
    return {
      day: Math.floor((instant.getTime() + IST_OFFSET_MS) / DAY_MS),
      time: instant.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }),
    };
  }

  // Saved date/time labels without an offset are IST, not the phone's timezone.
  const localIso = start.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
  const label = start.replace(/^[A-Za-z]{3,9},\s*/, "");
  const dayFirst = label.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})\b/);
  const monthFirst = label.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/);
  const datedLabel = dayFirst || monthFirst;
  if (!localIso && !datedLabel) return null;

  const year = Number(localIso ? localIso[1] : datedLabel![3]);
  const month = localIso
    ? Number(localIso[2]) - 1
    : MONTHS.indexOf((dayFirst ? dayFirst[2] : monthFirst![1]).slice(0, 3).toLowerCase());
  const day = Number(localIso ? localIso[3] : dayFirst ? dayFirst[1] : monthFirst![2]);
  const date = new Date(Date.UTC(year, month, day));
  if (month < 0 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return { day: date.getTime() / DAY_MS, time: clockLabel(start) };
}

/** Presentation only: never use this label to schedule, sort, or gate a call. */
export function formatConsultationSchedule(booking: Booking, now = new Date()) {
  const original = booking.appointmentSlot || booking.timeSlot || booking.scheduledDate;
  if (original && /emergency|immediate/i.test(original)) return original;
  const appointmentSchedule = savedSchedule(booking.appointmentSlot);
  const slotSchedule = savedSchedule(booking.timeSlot);
  const schedule = appointmentSchedule
    || slotSchedule
    || savedSchedule(booking.scheduledDate);
  if (!schedule) return formatTime(original);

  const today = Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS);
  const dateLabel = schedule.day === today
    ? "Today"
    : schedule.day === today + 1
      ? "Tomorrow"
      : new Date(schedule.day * DAY_MS).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short" });
  const time = appointmentSchedule?.time || clockLabel(booking.appointmentSlot)
    || slotSchedule?.time || clockLabel(booking.timeSlot) || schedule.time;
  return time ? `${dateLabel}, ${time}` : dateLabel;
}