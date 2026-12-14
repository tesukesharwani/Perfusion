import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyNetInfoState,
  shouldPauseBackgroundRequests,
} from "../lib/network-status.ts";

test("Wi-Fi connected with isInternetReachable === false is classified as offline", () => {
  const result = classifyNetInfoState({
    type: "wifi",
    isConnected: true,
    isInternetReachable: false,
    details: null,
  });
  assert.equal(result.status, "offline");
  assert.equal(result.isOffline, true);
  assert.equal(result.isOnlineForQueries, false);
  assert.equal(shouldPauseBackgroundRequests(result), true);
});

test("Wi-Fi connected with unknown reachability (null) is uncertain, not claimed online", () => {
  const result = classifyNetInfoState({
    type: "wifi",
    isConnected: true,
    isInternetReachable: null,
    details: null,
  });
  assert.equal(result.status, "uncertain");
  assert.equal(result.isUncertain, true);
  assert.equal(result.isOffline, false);
  assert.equal(result.isOnlineForQueries, true);
  assert.equal(shouldPauseBackgroundRequests(result), false);
});

test("Reachable 2G and 3G cellular connections are classified as weak", () => {
  for (const gen of ["2g", "3g"]) {
    const result = classifyNetInfoState({
      type: "cellular",
      isConnected: true,
      isInternetReachable: true,
      details: { cellularGeneration: gen },
    });
    assert.equal(result.status, "weak");
    assert.equal(result.isWeak, true);
    assert.equal(result.isOffline, false);
    assert.equal(result.isOnlineForQueries, true);
  }
});

test("Reachable Wi-Fi and 4G/5G cellular connections are classified as online", () => {
  const wifi = classifyNetInfoState({
    type: "wifi",
    isConnected: true,
    isInternetReachable: true,
    details: null,
  });
  assert.equal(wifi.status, "online");
  assert.equal(wifi.isWeak, false);
  assert.equal(wifi.isOffline, false);

  const lte = classifyNetInfoState({
    type: "cellular",
    isConnected: true,
    isInternetReachable: true,
    details: { cellularGeneration: "4g" },
  });
  assert.equal(lte.status, "online");
  assert.equal(lte.isWeak, false);
});

test("Disconnected device is offline and pauses background requests", () => {
  const result = classifyNetInfoState({
    type: "none",
    isConnected: false,
    isInternetReachable: false,
    details: null,
  });
  assert.equal(result.status, "offline");
  assert.equal(shouldPauseBackgroundRequests(result), true);
});
