import assert from "node:assert/strict";
import test from "node:test";
import { filterPastTimeWindows, getIstClock } from "./consultation-slot-visibility";
import { getConsultantBookableSlots } from "../../../api-server/src/services/consultant-availability";
import { parseConsultationStart } from "../../../api-server/src/services/consultation-lifecycle";

const date = "2026-10-06";
const window = { from: "9:00 AM", to: "5:00 PM" };
const consultant = { status: "active", slotSeries: [{ days: ["Tue", "Wed"], ...window }] };

function choices(clock: string) {
  const now = new Date(`${date}T${clock}:00+05:30`);
  const slots = getConsultantBookableSlots(consultant, [], [], date, date, now)
    .flatMap(day => day.slots);
  return filterPastTimeWindows([window], date, slots, now);
}

test("before the window starts, today shows all existing 30-minute slots", () => {
  const visible = choices("08:00");
  assert.equal(visible.length, 16);
  assert.equal(visible[0].from, "9:00 AM");
  assert.equal(visible.at(-1)?.to, "5:00 PM");
});

test("at 10 AM, the active 9 AM–5 PM window still offers future slots", () => {
  const visible = choices("10:00");
  assert.equal(visible.length, 13);
  assert.equal(visible[0].from, "10:30 AM");
  assert.equal(visible.at(-1)?.from, "4:30 PM");
  for (const slot of visible) {
    const start = parseConsultationStart(slot.appointmentSlot);
    assert.ok(start && start.getTime() > new Date(`${date}T10:00:00+05:30`).getTime());
  }
});

test("at 3 PM, the remaining slots stay visible", () => {
  assert.deepEqual(choices("15:00").map(slot => slot.from), ["3:30 PM", "4:00 PM", "4:30 PM"]);
});

test("at and after the end of the window, today has no slots", () => {
  assert.deepEqual(choices("17:00"), []);
  assert.deepEqual(choices("18:00"), []);
});

test("future dates preserve existing window labels, order and values", () => {
  const windows = [{ from: "2:00 PM", to: "5:00 PM" }, window];
  const snapshot = structuredClone(windows);
  assert.deepEqual(filterPastTimeWindows(windows, "2026-10-07", [], new Date(`${date}T18:00:00+05:30`)),
    [window, snapshot[0]]);
  assert.deepEqual(windows, snapshot);
});

test("IST determines today even when UTC is still on the previous day", () => {
  const now = new Date("2026-10-05T18:45:00Z");
  assert.equal(getIstClock(now).date, date);
  const slots = getConsultantBookableSlots(consultant, [], [], date, date, now).flatMap(day => day.slots);
  assert.equal(filterPastTimeWindows([window], date, slots, now).length, 16);
  assert.deepEqual(filterPastTimeWindows([window], "2026-10-05", slots, now), []);
});

test("refresh filters previously returned slots as their actual start passes", () => {
  const initialNow = new Date(`${date}T08:00:00+05:30`);
  const slots = getConsultantBookableSlots(consultant, [], [], date, date, initialNow).flatMap(day => day.slots);
  const visible = filterPastTimeWindows([window], date, slots, new Date(`${date}T15:01:00+05:30`));
  assert.deepEqual(visible.map(slot => slot.from), ["3:30 PM", "4:00 PM", "4:30 PM"]);
});

test("today respects the generator's existing overrides, paused days and booked exclusions", () => {
  const now = new Date(`${date}T10:00:00+05:30`);
  const overridden = getConsultantBookableSlots(consultant,
    [{ date, isPaused: false, customFrom: "2:00 PM", customTo: "3:00 PM" }],
    [], date, date, now).flatMap(day => day.slots);
  assert.deepEqual(filterPastTimeWindows([window], date, overridden, now).map(slot => slot.from),
    ["2:00 PM", "2:30 PM"]);
  const booked = getConsultantBookableSlots(consultant,
    [{ date, isPaused: false, customFrom: "2:00 PM", customTo: "3:00 PM" }],
    [{ status: "booked", appointmentSlot: overridden[0].appointmentSlot }],
    date, date, now).flatMap(day => day.slots);
  assert.deepEqual(filterPastTimeWindows([window], date, booked, now).map(slot => slot.from), ["2:30 PM"]);
  const paused = getConsultantBookableSlots(consultant, [{ date, isPaused: true }], [], date, date, now)
    .flatMap(day => day.slots);
  assert.deepEqual(filterPastTimeWindows([window], date, paused, now), []);
});
