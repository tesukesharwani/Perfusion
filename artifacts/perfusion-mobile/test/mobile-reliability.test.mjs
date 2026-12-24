import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { fetchWithTimeout } from "../lib/request-timeout.ts";
import { clearSessionQueries } from "../lib/query-session.ts";
import { selectRemoteParticipant, hasLiveRemoteVideo } from "../lib/call-participants.ts";
import { draftAfterSend } from "../lib/chat-draft.ts";
import { notifySessionUnauthorized, onSessionUnauthorized } from "../lib/session-events.ts";

const reactNativeStubHook = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "react-native") return { shortCircuit: true, url: "virtual:react-native" };
  return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
  if (url === "virtual:react-native") {
    return { shortCircuit: true, format: "module", source: "export const Platform = { OS: 'ios' };" };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(reactNativeStubHook).toString("base64")}`);
const { mobileRequestHeaders } = await import("../lib/request-headers.ts");

test("HTTP success preserves options and uses a cancellable signal", async () => {
  const response = new Response("ok");
  const result = await fetchWithTimeout("https://example.test/api", { method: "POST" }, 100, async (_url, options) => {
    assert.equal(options.method, "POST");
    assert.equal(options.signal.aborted, false);
    return response;
  });
  assert.equal(result, response);
});

const waitForAbort = (_url, options) => new Promise((_resolve, reject) => {
  const abort = () => reject(new DOMException("Aborted", "AbortError"));
  if (options.signal.aborted) abort();
  else options.signal.addEventListener("abort", abort, { once: true });
});

test("stalled HTTP requests abort and expose a useful timeout message", async () => {
  await assert.rejects(fetchWithTimeout("https://example.test", {}, 5, waitForAbort), /timed out/);
});
test("caller cancellation remains cancellation, not a timeout", async () => {
  const controller = new AbortController();
  const pending = fetchWithTimeout("https://example.test", { signal: controller.signal }, 500, waitForAbort);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
test("already-aborted requests are not allowed to continue", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(fetchWithTimeout("https://example.test", { signal: controller.signal }, 500, waitForAbort), { name: "AbortError" });
});
test("ordinary network errors retain their original error", async () => {
  const failure = new Error("offline");
  await assert.rejects(fetchWithTimeout("https://example.test", {}, 100, async () => { throw failure; }), (error) => error === failure);
});
for (const [name, source] of [
  ["record", { "X-Test": "one", "Content-Type": "text/plain" }],
  ["Headers object", new Headers({ "X-Test": "one", "Content-Type": "text/plain" })],
  ["tuple array", [["X-Test", "one"], ["Content-Type", "text/plain"]]],
]) {
  test(`mobile request accepts ${name} headers without losing authentication`, () => {
    const headers = mobileRequestHeaders(source, "synthetic-session");
    assert.equal(headers.get("X-Test"), "one");
    assert.equal(headers.get("Content-Type"), "text/plain");
    assert.equal(headers.get("X-Mobile-Client"), "1");
    assert.equal(headers.get("Cookie"), "synthetic-session");
  });
}
test("no session cookie is manufactured for logged-out users", () => {
  assert.equal(mobileRequestHeaders().has("Cookie"), false);
});
test("account change clears clinical queries and mutation records", () => {
  const client = new QueryClient();
  client.setQueryData(["case-file", "synthetic-patient"], { private: true });
  client.getMutationCache().build(client, { mutationKey: ["advisory"] });
  clearSessionQueries(client);
  assert.equal(client.getQueryCache().getAll().length, 0);
  assert.equal(client.getMutationCache().getAll().length, 0);
});
test("late query responses cannot repopulate a cleared account cache", async () => {
  const client = new QueryClient();
  let finish;
  let signal;
  const pending = client.fetchQuery({
    queryKey: ["clinical-data"],
    queryFn: (context) => {
      signal = context.signal;
      return new Promise((resolve) => { finish = resolve; });
    },
  }).catch(() => undefined);
  clearSessionQueries(client);
  assert.equal(signal.aborted, true);
  finish({ patient: "old-account" });
  await pending;
  assert.equal(client.getQueryData(["clinical-data"]), undefined);
});
test("completed send clears only the draft actually sent", () => {
  assert.equal(draftAfterSend(" first ", " first "), "");
  assert.equal(draftAfterSend("second", "first"), "second");
  assert.equal(draftAfterSend("first extended", "first"), "first extended");
});
test("session listeners can be removed without leaking callbacks", () => {
  let called = 0;
  const dispose = onSessionUnauthorized(() => called++);
  notifySessionUnauthorized();
  dispose();
  notifySessionUnauthorized();
  assert.equal(called, 1);
});
const stream = (...states) => ({ getVideoTracks: () => states.map((readyState) => ({ readyState })) });
test("both call directions choose the other user, never the local preview", () => {
  const seeker = { userId: "seeker", videoStream: stream("live") };
  const provider = { userId: "provider", videoStream: stream("live") };
  assert.equal(selectRemoteParticipant([seeker, provider], "seeker"), provider);
  assert.equal(selectRemoteParticipant([provider, seeker], "provider"), seeker);
});
test("a call with no remote participant does not fall back to self", () => {
  assert.equal(selectRemoteParticipant([], "seeker"), null);
  assert.equal(selectRemoteParticipant([{ userId: "seeker" }], "seeker"), null);
});
test("remote video requires a live REMOTE track, not a local or ended track", () => {
  assert.equal(hasLiveRemoteVideo([{ userId: "local", videoStream: stream("live") }], "local"), false);
  assert.equal(hasLiveRemoteVideo([{ userId: "remote", videoStream: stream("ended") }], "local"), false);
  assert.equal(hasLiveRemoteVideo([{ userId: "remote" }], "local"), false);
  assert.equal(hasLiveRemoteVideo([{ userId: "remote", videoStream: stream("ended", "live") }], "local"), true);
});