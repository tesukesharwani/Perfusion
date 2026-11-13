import assert from "node:assert/strict";
import test from "node:test";
import { createMobileAccessAcknowledger } from "../lib/mobile-access.ts";

const settle = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function fixture(platform = "android", deliver = async () => {}) {
  let state = { account: { id: "seeker", role: "care_seeker" }, epoch: 1, recovering: false };
  let calls = 0;
  const acknowledge = createMobileAccessAcknowledger(platform, () => state, async guard => { calls++; await deliver(guard); });
  return { acknowledge, get calls() { return calls; }, get state() { return state; }, set state(next) { state = next; } };
}

test("accepted native Seeker sessions count regardless of setup screens; Web and other roles do not", async () => {
  for (const platform of ["android", "ios", "web"]) {
    const f = fixture(platform);
    f.acknowledge(); await settle();
    assert.equal(f.calls, platform === "web" ? 0 : 1);
  }
  for (const role of ["provider", "admin"]) {
    const f = fixture(); f.state.account.role = role;
    f.acknowledge(); await settle(); assert.equal(f.calls, 0);
  }
  const f = fixture(); f.state.account = null;
  f.acknowledge(); await settle(); assert.equal(f.calls, 0);
});

test("deduplicates in-flight and successful work per account without delaying callers", async () => {
  const pending = deferred();
  const f = fixture("ios", () => pending.promise);
  assert.equal(f.acknowledge(), undefined);
  f.acknowledge(); await settle(); assert.equal(f.calls, 1);
  pending.resolve(); await settle();
  f.acknowledge(); await settle(); assert.equal(f.calls, 1);
  // Logout/login does not rewrite evidence, even if a new request is unnecessary.
  f.state.epoch++;
  f.acknowledge(); await settle(); assert.equal(f.calls, 1);
});

test("network/write failure is invisible to login and retries on a later refresh", async () => {
  let fail = true;
  const f = fixture("android", async () => { if (fail) throw new Error("offline"); });
  assert.doesNotThrow(() => f.acknowledge());
  await settle(); assert.equal(f.calls, 1);
  fail = false; f.acknowledge(); await settle(); assert.equal(f.calls, 2);
  f.acknowledge(); await settle(); assert.equal(f.calls, 2);
});

test("recovery-code publication and authenticated refresh during recovery do not count", async () => {
  const f = fixture(); f.state.recovering = true;
  f.acknowledge(); await settle(); assert.equal(f.calls, 0);
  f.acknowledge(); await settle(); assert.equal(f.calls, 0);
  f.state.recovering = false; f.acknowledge(); await settle(); assert.equal(f.calls, 1);
});

test("account switch before dispatch discards stale work", async () => {
  const f = fixture();
  f.acknowledge();
  f.state = { account: { id: "second", role: "care_seeker" }, epoch: 2, recovering: false };
  await settle(); assert.equal(f.calls, 0);
  f.acknowledge(); await settle(); assert.equal(f.calls, 1);
});

test("credential-read races cannot send as a changed account; late success cannot suppress retry", async () => {
  const pending = deferred();
  let sent = 0;
  const f = fixture("android", async guard => {
    await pending.promise;
    if (!guard()) throw new Error("Session changed");
    sent++;
  });
  f.acknowledge(); await settle();
  f.state.epoch++; f.state.account = { id: "second", role: "care_seeker" };
  pending.resolve(); await settle(); assert.equal(sent, 0);
  f.acknowledge(); await settle(); assert.equal(sent, 1);
  f.state.epoch++; f.state.account = { id: "seeker", role: "care_seeker" };
  f.acknowledge(); await settle(); assert.equal(sent, 2);
});

test("logout while delivery is pending cannot mark the next session acknowledged", async () => {
  const pending = deferred();
  const f = fixture("ios", () => pending.promise);
  f.acknowledge(); await settle();
  f.state = { account: null, epoch: 2, recovering: false };
  pending.resolve(); await settle();
  f.state = { account: { id: "seeker", role: "care_seeker" }, epoch: 3, recovering: false };
  f.acknowledge(); await settle(); assert.equal(f.calls, 2);
});

test("a fresh runtime, reinstall or second device acknowledges independently", async () => {
  for (let i = 0; i < 3; i++) {
    const f = fixture(); f.acknowledge(); await settle(); assert.equal(f.calls, 1);
  }
});
