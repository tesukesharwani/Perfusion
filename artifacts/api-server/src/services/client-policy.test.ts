import assert from "node:assert/strict";
import test from "node:test";
import { captureClientIdentity, clientPolicyError } from "./client-policy";
import { platformAccessConfig, appAssociationConfig } from "./platform-access";

test("Seeker Web cannot signal, receive events, join media, or subscribe push", () => {
  for (const path of [
    "/api/call/ring/booking", "/api/call/accept/booking", "/api/call/decline/booking",
    "/api/call/cancel/booking", "/api/call/end/booking", "/api/call/incoming",
    "/api/call/stream-credentials/booking", "/api/call-events",
    "/api/bookings/booking/call", "/api/bookings/room/room/daily-token", "/api/push/subscribe",
  ]) assert.ok(clientPolicyError("care_seeker", "web", false, "POST", path), path);
});
test("native Seekers and desktop Providers retain signalling", () => {
  for (const type of ["ios", "android"] as const) {
    assert.equal(clientPolicyError("care_seeker", type, false, "POST", "/api/call/ring/booking"), null);
  }
  assert.equal(clientPolicyError("provider", "web", false, "POST", "/api/call/accept/booking"), null);
  assert.equal(clientPolicyError("provider", "web", false, "POST", "/api/push/subscribe"), null);
});
test("touch Provider browsers cannot subscribe, and Admin is exempt", () => {
  assert.ok(clientPolicyError("provider", "web", true, "POST", "/api/push/subscribe"));
  assert.equal(clientPolicyError("admin", "web", true, "POST", "/api/push/subscribe"), null);
});
test("clinical updates, missed-call history and call-window reads remain available", () => {
  for (const path of ["/api/case-file-events", "/api/call/missed", "/api/bookings/id/call-window", "/api/bookings/id/call-document"]) {
    assert.equal(clientPolicyError("care_seeker", "web", false, "GET", path), null);
  }
});
test("Web directory is rename/delete only; native registration stays available", () => {
  assert.ok(clientPolicyError("care_seeker", "web", false, "POST", "/api/profile/callback-devices"));
  assert.equal(clientPolicyError("care_seeker", "android", false, "POST", "/api/profile/callback-devices"), null);
  assert.equal(clientPolicyError("care_seeker", "web", false, "PATCH", "/api/profile/callback-devices/id", {deviceName: "Ward tablet"}), null);
  assert.ok(clientPolicyError("care_seeker", "web", false, "PATCH", "/api/profile/callback-devices/id", {phoneNumber: "changed"}));
  assert.equal(clientPolicyError("care_seeker", "web", false, "DELETE", "/api/profile/callback-devices/id"), null);
});
test("a browser session cannot become native by changing a call header", () => {
  const session = { userId: "fixture", clientType: "web" };
  const headers: Record<string, string> = {"X-Mobile-Client": "1", "X-Client-Type": "android"};
  const req = {session, path: "/api/call/accept/id", method: "POST", get: (name: string) => headers[name]};
  let nextCalls = 0;
  captureClientIdentity(req as any, {} as any, (() => nextCalls++) as any);
  assert.equal(session.clientType, "web");
  assert.equal(nextCalls, 1);
});
test("native auth establishes platform; marketing requests do not create sessions", () => {
  const session: Record<string, unknown> = {};
  const req = {session, path: "/api/auth/login", method: "POST", get: (name: string) => ({"X-Mobile-Client": "1", "X-Client-Type": "ios"} as Record<string,string>)[name]};
  captureClientIdentity(req as any, {} as any, (() => {}) as any);
  assert.equal(session.clientType, "ios");
  const visitor: Record<string, unknown> = {};
  captureClientIdentity({session: visitor, path: "/", method: "GET", get: () => undefined} as any, {} as any, (() => {}) as any);
  assert.deepEqual(visitor, {});
});
test("touch gate defaults off and cannot activate without both HTTPS store URLs", () => {
  assert.equal(platformAccessConfig({}).gateEnabled, false);
  assert.equal(platformAccessConfig({TOUCH_DEVICE_GATE_ENABLED: "true"}).gateEnabled, false);
  assert.equal(platformAccessConfig({TOUCH_DEVICE_GATE_ENABLED: "true", GOOGLE_PLAY_URL: "https://play.google.com/store/apps/details?id=com.perfusion.mobile"}).gateEnabled, false);
  assert.equal(platformAccessConfig({TOUCH_DEVICE_GATE_ENABLED: "true", GOOGLE_PLAY_URL: "https://play.google.com/store/apps/details?id=com.perfusion.mobile", APP_STORE_URL: "https://apps.apple.com/app/id123456"}).gateEnabled, true);
});
test("association files never invent team IDs or signing fingerprints", () => {
  assert.deepEqual(appAssociationConfig({}), {teamId: null, fingerprints: []});
  assert.deepEqual(appAssociationConfig({IOS_APP_TEAM_ID: "invalid", ANDROID_APP_LINK_SHA256_FINGERPRINTS: "not-a-certificate"}), {teamId: null, fingerprints: []});
});
