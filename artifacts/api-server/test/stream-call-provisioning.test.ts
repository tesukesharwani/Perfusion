import assert from "node:assert/strict";
import test from "node:test";
import { provisionStreamCall, StreamCallProvisioningError } from "../src/services/stream-call-provisioning";
import { resolveConsultationLifecycle } from "../src/services/consultation-lifecycle";

function freshStream() {
  const users = new Set<string>();
  const events: string[] = [];
  const calls: { id: string; caller: string; members: string[] }[] = [];
  const client = {
    async upsertUsers(entries: { id: string }[]) {
      await Promise.resolve();
      entries.forEach(({ id }) => users.add(id));
      events.push("users");
    },
    video: {
      call(type: string, id: string) {
        assert.equal(type, "default");
        return {
          async getOrCreate(request: { data: { created_by_id: string; members: { user_id: string }[] } }) {
            const members = request.data.members.map(member => member.user_id);
            members.forEach(member => assert.ok(users.has(member), "Stream member must already exist"));
            events.push("call");
            calls.push({ id, caller: request.data.created_by_id, members });
          },
        };
      },
    },
  };
  return { client, users, events, calls };
}

for (const [caller, recipient] of [["seeker", "provider"], ["provider", "seeker"]]) {
  test(`first-ever ${caller} → ${recipient} call provisions both participants before creation`, async () => {
    const stream = freshStream();
    const stages: string[] = [];
    await provisionStreamCall(stream.client, "fresh-generation", caller, recipient, stage => stages.push(stage));
    assert.deepEqual(stream.events, ["users", "call"]);
    assert.deepEqual(stages, ["participants_ready", "call_created"]);
    assert.deepEqual(stream.calls, [{ id: "fresh-generation", caller, members: [caller, recipient] }]);
  });
}

test("redial provisions idempotently and creates a new generation, not an old call", async () => {
  const stream = freshStream();
  await provisionStreamCall(stream.client, "first", "seeker", "provider");
  await provisionStreamCall(stream.client, "second", "seeker", "provider");
  assert.equal(stream.users.size, 2);
  assert.deepEqual(stream.calls.map(call => call.id), ["first", "second"]);
});

test("participant provisioning failure stops call creation and exposes its stage internally", async () => {
  const stream = freshStream();
  const cause = Object.assign(new Error("upstream unavailable"), { code: 4 });
  stream.client.upsertUsers = async () => { throw cause; };
  await assert.rejects(provisionStreamCall(stream.client, "first", "seeker", "provider"), error => {
    assert.ok(error instanceof StreamCallProvisioningError);
    assert.equal(error.stage, "participants");
    assert.equal(error.cause, cause);
    return true;
  });
  assert.equal(stream.calls.length, 0);
});

test("invalid or self-call identities fail before contacting Stream", async () => {
  const stream = freshStream();
  for (const [caller, recipient] of [["same", "same"], ["", "provider"], ["seeker", ""]]) {
    await assert.rejects(provisionStreamCall(stream.client, "first", caller, recipient));
  }
  assert.deepEqual(stream.events, []);
});

test("call creation failure is distinguished from participant provisioning failure", async () => {
  const stream = freshStream();
  stream.client.video.call = () => ({
    async getOrCreate() { throw new Error("call service unavailable"); },
  });
  await assert.rejects(provisionStreamCall(stream.client, "first", "seeker", "provider"), error => {
    assert.ok(error instanceof StreamCallProvisioningError);
    assert.equal(error.stage, "call");
    return true;
  });
  assert.deepEqual(stream.events, ["users"]);
});

test("11:00 IST is callable exactly at start, still callable at 11:40, and unchanged by device/server timezone", () => {
  const booking = { status: "booked", appointmentSlot: "Sat, 3 Oct, 2026, 11:00 AM – 11:30 AM" };
  assert.equal(resolveConsultationLifecycle(booking, new Date("2026-10-03T05:29:59.999Z")).status, "scheduled");
  const start = resolveConsultationLifecycle(booking, new Date("2026-10-03T05:30:00Z"));
  assert.equal(start.status, "ongoing");
  assert.equal(start.startsAt?.toISOString(), "2026-10-03T05:30:00.000Z");
  assert.equal(start.expiresAt?.toISOString(), "2026-10-04T05:30:00.000Z");
  assert.equal(resolveConsultationLifecycle(booking, new Date("2026-10-03T06:10:00Z")).status, "ongoing");
  assert.equal(resolveConsultationLifecycle({ ...booking, status: "paused" }, new Date("2026-10-03T05:30:00Z")).status, "paused");
});