import assert from "node:assert/strict";
import test from "node:test";
import type { SafeUser } from "@workspace/db";
import { mobileAccessHandler, recordMobileAccess, ensureMobileAccessSchema, withAdminMobileAccess, recordConfirmedWebAccess } from "./mobile-access";
import { captureClientIdentity } from "./client-policy";
import { readFileSync } from "node:fs";
import { isAdmin, getUserById } from "../auth";
import { getPool } from "../db";
import { users as usersTable } from "@workspace/db";
import { getTableColumns } from "drizzle-orm";

const seeker = { id: "seeker", role: "care_seeker", isActive: true } as SafeUser;

async function request(options: {
  session?: Record<string, unknown>; headers?: Record<string, string | undefined>;
  user?: SafeUser | null; body?: unknown; query?: Record<string, unknown>; failure?: boolean;
} = {}) {
  const writes: { id: string; platform: string }[] = [];
  const headers = options.headers ?? { "X-Mobile-Client": "1", "X-Client-Type": "android" };
  const req = {
    session: options.session ?? { userId: "seeker", clientType: "android" },
    get: (key: string) => headers[key], body: options.body, query: options.query ?? {},
    path: "/api/auth/mobile-access", method: "POST",
  };
  captureClientIdentity(req as any, {} as any, () => {});
  let status = 200; let payload: unknown; const responseHeaders: Record<string, string> = {};
  const res = {
    set(key: string, value: string) { responseHeaders[key] = value; return this; },
    status(value: number) { status = value; return this; },
    json(value: unknown) { payload = value; return this; },
    end() { return this; },
  };
  await mobileAccessHandler({
    getUser: async id => {
      assert.equal(id, req.session.userId);
      return options.user === undefined ? seeker : options.user;
    },
    record: async (id, platform) => {
      if (options.failure) throw new Error("synthetic write failure");
      writes.push({ id, platform });
    },
  })(req as any, res as any, () => {});
  return { status, payload, writes, responseHeaders };
}

test("Android and iOS accepted sessions record pending verification/profile/approval accounts", async () => {
  for (const platform of ["android", "ios"]) {
    for (const role of ["care_seeker", "provider", "admin"]) {
    for (const state of [
      { emailVerified: false, approvalStatus: "pending", hospitalName: null },
      { emailVerified: true, approvalStatus: "pending", hospitalName: null },
      { emailVerified: true, approvalStatus: "rejected", hospitalName: "Fixture" },
      { emailVerified: true, approvalStatus: "approved", hospitalName: "Fixture" },
    ]) {
      const result = await request({
        headers: { "X-Mobile-Client": "1", "X-Client-Type": platform },
        session: { userId: seeker.id, clientType: platform },
        user: { ...seeker, role, ...state } as SafeUser,
      });
      assert.equal(result.status, 204);
      assert.equal(result.payload, undefined);
      assert.deepEqual(result.writes, [{ id: seeker.id, platform }]);
      assert.equal(result.responseHeaders["Cache-Control"], "no-store");
    }
    }
  }
});

test("unauthenticated, missing, inactive and unsupported accounts cannot acknowledge", async () => {
  assert.equal((await request({ session: {} })).status, 401);
  for (const user of [null, { ...seeker, isActive: false }]) {
    const result = await request({ user });
    assert.equal(result.status, 401); assert.deepEqual(result.writes, []);
  }
  for (const role of ["unknown", ""]) {
    const result = await request({ user: { ...seeker, role } as SafeUser });
    assert.equal(result.status, 403); assert.deepEqual(result.writes, []);
  }
});

test("Web, browser preview and mismatched declarations never count", async () => {
  for (const headers of [
    {}, { "X-Mobile-Client": "1", "X-Client-Type": "web" },
    { "X-Client-Type": "android" }, { "X-Mobile-Client": "1", "X-Client-Type": "ios" },
  ]) {
    const result = await request({ headers });
    assert.equal(result.status, 403); assert.deepEqual(result.writes, []);
  }
  const result = await request({ session: { userId: seeker.id, clientType: "web" } });
  assert.equal(result.status, 403);
});

test("old native sessions can establish platform without push or callback registration", async () => {
  assert.equal((await request({ session: { userId: seeker.id } })).status, 204);
});

test("provisional recovery including expired recovery permission cannot count", async () => {
  for (const passwordRecoveryVerifiedAt of [Date.now(), 0, Date.now() - 60 * 60 * 1000]) {
    const result = await request({ session: { userId: seeker.id, clientType: "android", passwordRecoveryVerifiedAt } });
    assert.equal(result.status, 403); assert.deepEqual(result.writes, []);
  }
  assert.equal((await request()).status, 204);
});

test("forged target accounts and timestamps are rejected rather than read or written", async () => {
  for (const body of [{ userId: "victim" }, { firstObservedAt: "2001-01-01" }, { accountId: "victim", timestamp: "fake" }, { source: "web" }, { latestAccessAt: "2001-01-01", latestAccessSource: "ios" }, [], "fake", null]) {
    const result = await request({ body });
    assert.equal(result.status, 400); assert.deepEqual(result.writes, []);
    assert.doesNotMatch(JSON.stringify(result.payload), /victim|firstObservedAt/);
  }
  assert.equal((await request({ query: { userId: "victim" } })).status, 400);
});

test("write failures return retryable errors without changing authentication", async () => {
  const session = { userId: seeker.id, clientType: "android" };
  const result = await request({ session, failure: true });
  assert.equal(result.status, 503);
  assert.deepEqual(session, { userId: seeker.id, clientType: "android" });
  assert.equal((await request({ session })).status, 204);
});

test("private persistence is additive, server-timed, atomic and never rewrites legacy evidence", async () => {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const database = { query: async (sql: string, values?: unknown[]) => { calls.push({ sql, values }); return { rows: [] }; } } as any;
  await ensureMobileAccessSchema(database);
  await recordMobileAccess(database, seeker.id, "android");
  assert.match(calls[0].sql, /first_observed_at timestamptz NOT NULL DEFAULT now\(\)/);
  assert.match(calls[0].sql, /user_id varchar PRIMARY KEY REFERENCES users\(id\)/);
  assert.match(calls[1].sql, /CREATE TABLE IF NOT EXISTS account_access/);
  assert.match(calls[2].sql, /statement_timestamp\(\)/);
  assert.match(calls[2].sql, /latest_source = CASE WHEN EXCLUDED.latest_at > stored.latest_at/);
  assert.doesNotMatch(calls[2].sql, /seeker_mobile_access|first_observed_at/);
  assert.deepEqual(calls[2].values, [seeker.id, "android"]);
  await assert.rejects(recordMobileAccess(database, seeker.id, "forged" as any));
});

test("admin enrichment includes all roles, preserves legacy unknown and serializes UTC without invented latest", async () => {
  const database = { query: async (_sql: string, values: unknown[]) => {
    assert.deepEqual(values, [[seeker.id, "unrecorded", "provider", "admin"]]);
    return { rows: [
      { user_id: seeker.id, first_observed_at: new Date("2026-11-12T06:00:00Z"), first_android_at: "2026-11-13T06:00:00Z" },
      { user_id: "provider", first_ios_at: "2026-11-13T07:00:00Z", latest_at: "2026-11-14T07:00:00Z", latest_source: "web" },
      { user_id: "admin", latest_at: "2026-11-14T08:00:00Z", latest_source: "web" },
    ] };
  } } as any;
  const users = [seeker, { ...seeker, id: "unrecorded" }, { ...seeker, id: "provider", role: "provider" }, { ...seeker, id: "admin", role: "admin" }];
  const result = await withAdminMobileAccess(database, users);
  assert.deepEqual(result.map(user => user.firstMobileAccessAt), ["2026-11-12T06:00:00.000Z", null, "2026-11-13T07:00:00.000Z", null]);
  assert.equal(result[0].legacyMobileAccessAt, "2026-11-12T06:00:00.000Z");
  assert.equal(result[0].firstAndroidAccessAt, "2026-11-13T06:00:00.000Z");
  assert.equal(result[0].latestAccessAt, null);
  assert.equal(result[2].firstAndroidAccessAt, null);
  assert.equal(result[2].latestAccessSource, "web");
  assert.equal("firstMobileAccessAt" in seeker, false);
});

test("only established successful active Web accounts count, including every role and restoration", async () => {
  for (const role of ["care_seeker", "provider", "admin"]) {
    const writes: unknown[][] = [];
    const database = { query: async (_sql: string, values: unknown[]) => { writes.push(values); } } as any;
    const req = { session: { userId: seeker.id, clientType: "web" }, get: () => undefined } as any;
    await recordConfirmedWebAccess(database, req, { ...seeker, role } as SafeUser);
    await recordConfirmedWebAccess(database, req, async () => ({ ...seeker, role } as SafeUser));
    assert.deepEqual(writes, [[seeker.id, "web"], [seeker.id, "web"]]);
    for (const session of [
      {}, { userId: seeker.id }, { userId: seeker.id, clientType: "android" },
      { userId: seeker.id, clientType: "ios" },
      { ...req.session, passwordRecoveryVerifiedAt: 0 },
      { ...req.session, mobileGoogleOAuthState: "mobile.fixture" },
    ]) {
      await recordConfirmedWebAccess(database, { ...req, session }, seeker);
    }
    for (const user of [null, { ...seeker, id: "victim" }, { ...seeker, isActive: false }, { ...seeker, role: "unknown" }]) {
      await recordConfirmedWebAccess(database, req, async () => user as SafeUser | null);
    }
    for (const headers of [{ "X-Mobile-Client": "1" }, { "X-Client-Type": "ios" }, { "X-Client-Type": "unknown" }]) {
      await recordConfirmedWebAccess(database, { ...req, get: (key: string) => (headers as any)[key] }, seeker);
    }
    assert.equal(writes.length, 2);
    const before = { ...req.session };
    await assert.doesNotReject(recordConfirmedWebAccess({ query: async () => { throw new Error("outage"); } } as any, req, seeker));
    assert.deepEqual(req.session, before);
    await recordConfirmedWebAccess(database, req, seeker);
    assert.equal(writes.length, 3);
  }
});

test("tracking read is confined to Admin list; broad user model and update allowlists do not include it", () => {
  const routes = readFileSync(new URL("../routes/routes.ts", import.meta.url), "utf8");
  const auth = readFileSync(new URL("../auth/routes.ts", import.meta.url), "utf8");
  const model = readFileSync(new URL("../../../../lib/db/src/schema/models/auth.ts", import.meta.url), "utf8");
  assert.match(routes, /app\.get\("\/api\/admin\/users", isAdmin,/);
  assert.equal(routes.match(/withAdminMobileAccess\(getPool\(\)/g)?.length, 1);
  const privateFields = /firstMobileAccess|firstObservedAt|firstAndroidAccess|firstIosAccess|latestAccess|legacyMobileAccess|seeker_mobile_access|account_access/;
  assert.doesNotMatch(model, privateFields);
  assert.doesNotMatch(auth, privateFields);
  for (const path of ["/api/admin/users/:id/profile", "/api/profile"]) {
    const update = routes.slice(routes.indexOf(`app.patch("${path}"`)).split("const updated")[0];
    assert.doesNotMatch(update, privateFields);
  }
});

test("actual Admin guard denies all non-admin readers and generic account serialization stays private", async () => {
  const pool = getPool();
  const originalQuery = pool.query;
  const columns = Object.keys(getTableColumns(usersTable));
  try {
    for (const role of ["care_seeker", "provider", "admin"]) {
      for (const active of [true, false]) {
        const account = { ...seeker, role, isActive: active, password: "synthetic-hash" } as Record<string, unknown>;
        // Drizzle requests rowMode=array. This is an isolated IO fixture, not
        // an application auth bypass or a real database account.
        pool.query = (async () => ({ rows: [columns.map(key => account[key] ?? null)] })) as any;
        let status = 200; let passed = false;
        const req = { session: { userId: seeker.id, destroy() {} } };
        const res = { status(value: number) { status = value; return this; }, json() {} };
        await isAdmin(req as any, res as any, () => { passed = true; });
        assert.equal(passed, role === "admin" && active);
        assert.equal(status, !active ? 401 : role === "admin" ? 200 : 403);
        const safeUser = await getUserById(seeker.id);
        assert.ok(safeUser);
        assert.equal("password" in safeUser, false);
        assert.equal("firstMobileAccessAt" in safeUser, false);
        assert.equal("firstObservedAt" in safeUser, false);
        for (const field of ["firstAndroidAccessAt", "firstIosAccessAt", "latestAccessAt", "latestAccessSource", "legacyMobileAccessAt"]) {
          assert.equal(field in safeUser, false);
        }
      }
    }
    let status = 200; let passed = false;
    await isAdmin({session:{}} as any, {
      status(value: number) { status = value; return this; }, json() {},
    } as any, () => { passed = true; });
    assert.equal(status, 401); assert.equal(passed, false);
  } finally {
    pool.query = originalQuery;
    await pool.end();
  }
});
