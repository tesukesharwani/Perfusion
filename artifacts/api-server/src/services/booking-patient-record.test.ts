import assert from "node:assert/strict";
import test from "node:test";
import { getBookingPatientRecord } from "./booking-patient-record";

const booking = {
  id: "fixture-current", userId: "fixture-hospital", patientId: "fixture-patient",
  patientName: "Fixture patient", patientAge: 40, patientGender: "female", patientContact: null,
};
const access = (provider = false) => ({
  booking, allowed: true, isSeeker: !provider, isProvider: provider, provider: null,
} as any);

function database(responses: unknown[][] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  return {
    calls,
    client: { query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      assert.match(sql.trim(), /^SELECT/i, "Patient history must never write data");
      return { rows: responses.shift() || [] };
    } } as any,
  };
}
const patient = { id: "fixture-patient", perfusionPatientId: "FIXFIX00001",
  fullName: "Fixture patient", age: 40, sex: "female", mobileNumbers: [] };
const past = (id: string) => ({ id, consultationId: id, serviceName: "Fixture consultant",
  providerName: null, appointmentSlot: null, status: "completed", createdAt: new Date("2026-01-01T00:00:00Z"),
  cursorAt: "2026-01-01T00:00:00.123456Z" });

test("denied participants cannot query any patient data", async () => {
  const db = database();
  await assert.rejects(getBookingPatientRecord({ ...access(), allowed: false }, "other", undefined, db.client),
    (error: any) => error.status === 403);
  assert.equal(db.calls.length, 0);
});
test("legacy booking remains unlinked without phone/name matching or account clinical profiles", async () => {
  const db = database();
  const result = await getBookingPatientRecord({ ...access(), booking: { ...booking, patientId: null } } as any,
    "fixture-hospital", undefined, db.client);
  assert.equal(result.scope, "legacy-booking");
  assert.equal(result.patient.id, null);
  assert.equal(result.patient.fullName, booking.patientName);
  assert.deepEqual(result.consultations, []);
  assert.equal(db.calls.length, 0);
});
test("hospital history binds both stored patient link and owning hospital and excludes the current booking", async () => {
  const db = database([[patient], [past("past-one")], []]);
  const result = await getBookingPatientRecord(access(), "fixture-hospital", undefined, db.client);
  assert.deepEqual(db.calls[0].params, [booking.patientId, booking.userId]);
  assert.deepEqual(db.calls[1].params.slice(0, 5),
    [booking.patientId, booking.userId, booking.id, true, "fixture-hospital"]);
  assert.match(db.calls[1].sql, /b\.id<>\$3/);
  assert.equal(result.scope, "hospital");
  assert.equal(result.consultations[0].status, "completed");
});
test("provider history never widens to other provider accounts", async () => {
  const db = database([[patient], [past("past-one")], []]);
  const result = await getBookingPatientRecord(access(true), "fixture-provider-user", undefined, db.client);
  assert.equal(db.calls[1].params[3], false);
  assert.equal(db.calls[1].params[4], "fixture-provider-user");
  assert.match(db.calls[1].sql, /pr\.id=b\.provider_id AND pr\.user_id=\$5/);
  assert.equal(result.scope, "provider-participant");
});
test("missing or wrong-hospital patient links fail explicitly rather than return unrelated identity", async () => {
  const db = database([[]]);
  await assert.rejects(getBookingPatientRecord(access(), "fixture-hospital", undefined, db.client),
    (error: any) => error.status === 404);
  assert.equal(db.calls.length, 1);
});
test("invalid cursors do not access the database", async () => {
  const db = database();
  await assert.rejects(getBookingPatientRecord(access(), "fixture-hospital", "bad cursor", db.client),
    (error: any) => error.status === 400);
  assert.equal(db.calls.length, 0);
});
test("pagination is bounded and retains cursor microseconds without returning private file URLs", async () => {
  const rows = Array.from({ length: 31 }, (_, i) => past(`past-${i}`));
  const db = database([[patient], rows, [{ id: "advisory", bookingId: "past-0",
    authorUserId: "fixture-provider-user", narrative: "Fixture immutable advisory",
    authoredAt: new Date(), attachmentIds: [] }]]);
  const result = await getBookingPatientRecord(access(), "fixture-hospital", undefined, db.client);
  assert.equal(result.consultations.length, 30);
  const cursor = JSON.parse(Buffer.from(result.nextCursor!, "base64url").toString());
  assert.equal(cursor.at, "2026-01-01T00:00:00.123456Z");
  assert.equal(cursor.id, "past-29");
  assert.equal(result.consultations[0].advisories.length, 1);
  assert.equal("pdfUrl" in result.consultations[0].advisories[0], false);
  const next = database([[patient], [], []]);
  await getBookingPatientRecord(access(), "fixture-hospital", result.nextCursor!, next.client);
  assert.equal(next.calls[1].params[5], cursor.at);
  assert.equal(next.calls[1].params[6], cursor.id);
});
