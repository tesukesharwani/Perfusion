import type { BookableSlot } from "@workspace/api-client-react";

export const IST_TIME_ZONE = "Asia/Kolkata";

export function getIstClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIME_ZONE,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = Number(value("year"));
  const month = Number(value("month"));
  const day = Number(value("day"));
  return {
    year,
    month,
    day,
    weekday: value("weekday"),
    minutes: Number(value("hour")) * 60 + Number(value("minute")),
    date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

type TimeWindow = { from: string; to: string; appointmentSlot?: string };

function parseTimeToMinutes(timeStr: string): number {
  const m = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!m) return 0;
  let h = parseInt(m[1]);
  const min = parseInt(m[2]);
  const ampm = m[3].toUpperCase();
  if (ampm === "PM" && h !== 12) h += 12;
  if (ampm === "AM" && h === 12) h = 0;
  return h * 60 + min;
}

function formatSlotClock(clock: string): string {
  const [hour, minute] = clock.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour >= 12 && hour < 24 ? "PM" : "AM"}`;
}

/** Today uses actual server-generated slots, not the weekly window's start.
 * Future dates retain the existing window choices and ordering.
 */
export function filterPastTimeWindows(
  windows: TimeWindow[],
  dateStr: string,
  todaySlots: BookableSlot[] = [],
  now = new Date(),
): TimeWindow[] {
  const today = getIstClock(now).date;
  if (dateStr < today) return [];
  if (dateStr === today) {
    return todaySlots
      .filter((slot) => slot.date === dateStr &&
        Date.parse(`${slot.date}T${slot.start}:00+05:30`) > now.getTime())
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((slot) => ({
        from: formatSlotClock(slot.start),
        to: formatSlotClock(slot.end),
        appointmentSlot: slot.appointmentSlot,
      }));
  }
  return [...windows].sort((a, b) => parseTimeToMinutes(a.from) - parseTimeToMinutes(b.from));
}
