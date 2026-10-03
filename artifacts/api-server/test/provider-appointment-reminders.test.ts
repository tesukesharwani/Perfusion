import assert from "node:assert/strict";
import test from "node:test";
import {
  fireDueAppointmentReminderRecipients,
  fireDueProviderAppointmentReminders,
} from "../src/services/seeker-appointment-reminders";

type Dependencies = NonNullable<Parameters<typeof fireDueProviderAppointmentReminders>[1]>;

function fixture() {
  const appointmentSlot = new Date(Date.now() + 5 * 60_000).toISOString();
  const claims = new Set<string>();
  const events: string[] = [];
  const lockKeys: string[] = [];
  const calls: { phone: string; message: string }[] = [];
  let phone = "+919876543210";
  let available = true;
  let locked = true;
  let outcome: "success" | "null" | "throw" = "success";
  let lookup = "";
  const client = {
    async query(sql: string, parameters: string[] = []) {
      if (sql.includes("pg_try_advisory_xact_lock")) {
        lockKeys.push(parameters[0]);
        return { rows: [{ locked }] };
      }
      if (sql.includes("FROM bookings b")) {
        lookup = sql;
        if (!available) return { rows: [] };
        // Support the unmodified seeker path in the combined-job isolation test.
        if (sql.includes("consultation_callback_devices")) {
          return { rows: [{ id: "booking", appointmentSlot, deviceId: "seeker-device", phoneNumber: "+919876543211" }] };
        }
        return { rows: [{ id: "booking", appointmentSlot, providerUserId: "provider-user", phoneNumber: phone }] };
      }
      if (sql.includes("SET sent_at")) events.push(`record:${parameters[1]}`);
      return { rows: [] };
    },
    release() {},
  };
  const pool = {
    async query(sql: string, parameters: string[] = []) {
      if (sql.startsWith("INSERT INTO seeker_appointment_reminders")) {
        const key = `${parameters[0]}:${parameters[1]}`;
        if (claims.has(key)) return { rows: [] };
        claims.add(key);
        events.push(`claim:${parameters[1]}`);
        return { rows: [{ booking_id: parameters[0] }] };
      }
      return { rows: [{ id: "booking", appointmentSlot }] };
    },
    async connect() { return client; },
  };
  const dependencies: Dependencies = {
    pool: pool as unknown as Dependencies["pool"],
    sendVoice: async (phoneNumber, message) => {
      calls.push({ phone: phoneNumber, message });
      events.push("send");
      if (outcome === "throw" && phoneNumber === phone) throw new Error("Provider call failed");
      return outcome === "null" ? null : "CAaccepted";
    },
  };
  return {
    dependencies, calls, claims, events, lockKeys, appointmentSlot,
    lookup: () => lookup,
    phone: (value: string) => { phone = value; },
    available: (value: boolean) => { available = value; },
    locked: (value: boolean) => { locked = value; },
    outcome: (value: typeof outcome) => { outcome = value; },
  };
}

test("provider uses the linked account's registered phone, same voice flow and durable claim before dialing", async () => {
  const f = fixture();
  await fireDueProviderAppointmentReminders(new Date(), f.dependencies);
  await fireDueProviderAppointmentReminders(new Date(), f.dependencies);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].phone, "+919876543210");
  assert.equal(f.calls[0].message, "Hello. This is a reminder from Perfusion Healthcare. Your consultation starts soon. Please be ready to join the call in the Perfusion app.");
  assert.deepEqual(f.events, ["claim:provider:provider-user", "send", "record:provider:provider-user"]);
  assert.match(f.lookup(), /p\.id = b\.provider_id/);
  assert.match(f.lookup(), /u\.id = p\.user_id/);
  assert.match(f.lookup(), /u\.phone AS "phoneNumber"/);
  assert.match(f.lookup(), /FOR SHARE OF b, p, u/);
});

for (const outcome of ["null", "throw"] as const) {
  test(`provider ${outcome} outcome remains at-most-once across subsequent ticks`, async () => {
    const f = fixture();
    f.outcome(outcome);
    await fireDueProviderAppointmentReminders(new Date(), f.dependencies);
    await fireDueProviderAppointmentReminders(new Date(), f.dependencies);
    assert.equal(f.calls.length, 1);
    assert.equal(f.claims.size, 1);
  });
}

test("provider failure does not stop or duplicate the existing seeker reminder", async () => {
  const f = fixture();
  f.outcome("throw");
  await fireDueAppointmentReminderRecipients(new Date(), f.dependencies);
  await fireDueAppointmentReminderRecipients(new Date(), f.dependencies);
  assert.deepEqual(f.calls.map(call => call.phone), ["+919876543211", "+919876543210"]);
  assert.ok(f.claims.has("booking:seeker-device"));
  assert.ok(f.claims.has("booking:provider:provider-user"));
  assert.deepEqual(f.lockKeys.slice(0, 2), ["booking", "provider:booking"], "Provider locks must not contend with Seeker locks");
});

test("missing/invalid provider phone or another scheduler's lock never results in a call or claim", async () => {
  for (const condition of ["missing", "invalid", "locked"]) {
    const f = fixture();
    if (condition === "missing") f.available(false);
    if (condition === "invalid") f.phone("not-a-phone");
    if (condition === "locked") f.locked(false);
    await fireDueProviderAppointmentReminders(new Date(), f.dependencies);
    assert.equal(f.calls.length, 0);
    assert.equal(f.claims.size, 0);
  }
});

test("provider uses the existing ten-minute eligibility window, not start-time or catch-up reminders", async () => {
  const f = fixture();
  const start = new Date(f.appointmentSlot).getTime();
  await fireDueProviderAppointmentReminders(new Date(start - 600_001), f.dependencies);
  await fireDueProviderAppointmentReminders(new Date(start), f.dependencies);
  await fireDueProviderAppointmentReminders(new Date(start + 1), f.dependencies);
  assert.equal(f.calls.length, 0);
});