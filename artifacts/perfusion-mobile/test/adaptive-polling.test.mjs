import assert from "node:assert/strict";
import test from "node:test";
import { computeAdaptivePollInterval } from "../lib/adaptive-polling.ts";

test("uses base 15s interval on normal active network", () => {
  assert.equal(
    computeAdaptivePollInterval({
      baseMs: 15_000,
      isActive: true,
      isOffline: false,
      isWeak: false,
    }),
    15_000,
  );
});

test("increases 15s interval to 35s and 30s interval to 45s on weak networks", () => {
  assert.equal(
    computeAdaptivePollInterval({
      baseMs: 15_000,
      isActive: true,
      isOffline: false,
      isWeak: true,
    }),
    35_000,
  );
  assert.equal(
    computeAdaptivePollInterval({
      baseMs: 30_000,
      isActive: true,
      isOffline: false,
      isWeak: true,
    }),
    45_000,
  );
});

test("pauses polling when offline or inactive/backgrounded", () => {
  assert.equal(
    computeAdaptivePollInterval({
      baseMs: 15_000,
      isActive: true,
      isOffline: true,
      isWeak: false,
    }),
    false,
  );
  assert.equal(
    computeAdaptivePollInterval({
      baseMs: 15_000,
      isActive: false,
      isOffline: false,
      isWeak: false,
    }),
    false,
  );
});
