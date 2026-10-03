import assert from "node:assert/strict";
import test from "node:test";
import { navigationStartupState } from "../lib/navigation-startup.ts";

test("initial authentication and device checks keep the welcome gate", () => {
  assert.ok(navigationStartupState(null, null, true, false).showWelcome);
  assert.ok(navigationStartupState("seeker", null, false, true).showWelcome);
});

test("returning from a document picker keeps an initialized account's navigator mounted", () => {
  const ready = navigationStartupState("seeker", null, false, false);
  assert.equal(ready.showWelcome, false);
  const refreshing = navigationStartupState("seeker", ready.readyUserId, false, true);
  assert.equal(refreshing.showWelcome, false);
  assert.equal(refreshing.readyUserId, "seeker");
  assert.equal(navigationStartupState("seeker", refreshing.readyUserId, false, false).showWelcome, false);
});

test("logout and account switching do not carry over the initialization exemption", () => {
  const loggedOut = navigationStartupState(null, "seeker", false, false);
  assert.equal(loggedOut.readyUserId, null);
  assert.ok(navigationStartupState("seeker", loggedOut.readyUserId, false, true).showWelcome);
  assert.ok(navigationStartupState("another-seeker", "seeker", false, true).showWelcome);
  assert.ok(navigationStartupState("seeker", "seeker", true, false).showWelcome);
});