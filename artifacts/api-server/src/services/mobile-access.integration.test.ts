import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { getPool } from "../db";
import { ensureMobileAccessSchema, recordAccountAccess, withAdminMobileAccess } from "./mobile-access";

test("PostgreSQL preserves independent firsts, legacy evidence and atomic latest under repeated/concurrent/delayed writes", async () => {
  const pool = getPool();
  // Isolated disposable schema: no application accounts, sessions or backfill.
  const schema = `account_access_test_${randomUUID().replaceAll("-", "")}`;
  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`CREATE TABLE "${schema}".users (id varchar PRIMARY KEY, created_at timestamptz DEFAULT now())`);
    const scoped = {
      query: (sql: string, values?: unknown[]) => pool.query(
        sql.replace(/\b(seeker_mobile_access|account_access)\b/g, table => `"${schema}".${table}`)
          .replace("REFERENCES users", `REFERENCES "${schema}".users`), values,
      ),
    } as any;
    await ensureMobileAccessSchema(scoped);
    await client.query(`INSERT INTO "${schema}".users (id) VALUES ('seeker'), ('provider'), ('admin'), ('legacy'), ('missing')`);
    const created = (await client.query(`SELECT * FROM "${schema}".users ORDER BY id`)).rows;
    await client.query(`INSERT INTO "${schema}".seeker_mobile_access (user_id, first_observed_at)
      VALUES ('seeker', '2020-01-01T00:00:00Z'), ('legacy', '2021-01-01T00:00:00Z')`);
    const legacyRows = (await scoped.query("SELECT * FROM seeker_mobile_access ORDER BY user_id")).rows;
    await ensureMobileAccessSchema(scoped);
    const users = [
      { id: "seeker", role: "care_seeker" }, { id: "provider", role: "provider" },
      { id: "admin", role: "admin" }, { id: "legacy", role: "provider" }, { id: "missing", role: "care_seeker" },
    ];
    const before = (await client.query("SELECT clock_timestamp() AS now")).rows[0].now;
    await Promise.all(users.slice(0, 3).map(user => Promise.all(
      Array.from({ length: 12 }, (_, i) => recordAccountAccess(scoped, user.id, i % 2 ? "ios" : "android")),
    )));
    const after = (await client.query("SELECT clock_timestamp() AS now")).rows[0].now;
    const firsts = await withAdminMobileAccess(scoped, users);
    for (const user of firsts.slice(0, 3)) {
      assert.ok(user.firstAndroidAccessAt && user.firstIosAccessAt && user.latestAccessAt);
      for (const at of [user.firstAndroidAccessAt, user.firstIosAccessAt, user.latestAccessAt]) {
        assert.ok(Date.parse(at) >= before.getTime() && Date.parse(at) <= after.getTime());
      }
    }
    assert.equal(firsts[0].firstMobileAccessAt, "2020-01-01T00:00:00.000Z");
    assert.equal(firsts[3].firstMobileAccessAt, "2021-01-01T00:00:00.000Z");
    assert.equal(firsts[3].latestAccessAt, null);
    assert.equal(firsts[3].firstAndroidAccessAt, null);
    assert.equal(firsts[4].firstMobileAccessAt, null);
    for (const source of ["web", "ios", "android", "web"] as const) {
      await new Promise(resolve => setTimeout(resolve, 5));
      await Promise.all(users.slice(0, 3).map(user => recordAccountAccess(scoped, user.id, source)));
      const next = await withAdminMobileAccess(scoped, users);
      for (let i = 0; i < 3; i++) {
        assert.equal(next[i].firstAndroidAccessAt, firsts[i].firstAndroidAccessAt);
        assert.equal(next[i].firstIosAccessAt, firsts[i].firstIosAccessAt);
        assert.equal(next[i].latestAccessSource, source);
        assert.ok(Date.parse(next[i].latestAccessAt!) > Date.parse(firsts[i].latestAccessAt!));
      }
    }
    // An older server observation reaches the row after a newer write.
    // Delay only execution, never provide a client-controlled timestamp.
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const delayed = {
      query: (sql: string, values: unknown[]) => {
        const pending = scoped.query(sql.replace("statement_timestamp(), $2",
          "statement_timestamp(), $2 FROM (SELECT pg_sleep(0.25)) AS delay"), values);
        started();
        return pending;
      },
    } as any;
    const old = recordAccountAccess(delayed, "missing", "android");
    await ready;
    await new Promise(resolve => setTimeout(resolve, 75));
    await recordAccountAccess(scoped, "missing", "web");
    await recordAccountAccess(scoped, "missing", "android");
    const newest = (await scoped.query("SELECT * FROM account_access WHERE user_id = $1", ["missing"])).rows[0];
    await old;
    const merged = (await scoped.query("SELECT * FROM account_access WHERE user_id = $1", ["missing"])).rows[0];
    assert.equal(merged.latest_at.toISOString(), newest.latest_at.toISOString());
    assert.equal(merged.latest_source, newest.latest_source);
    assert.ok(merged.first_android_at < newest.first_android_at);
    assert.equal(merged.first_ios_at, null);
    assert.deepEqual((await scoped.query("SELECT * FROM seeker_mobile_access ORDER BY user_id")).rows, legacyRows);
    assert.deepEqual((await client.query(`SELECT * FROM "${schema}".users ORDER BY id`)).rows, created);
    assert.equal((await scoped.query("SELECT count(*)::int AS count FROM account_access")).rows[0].count, 4);
    assert.deepEqual((await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'seeker_mobile_access' ORDER BY ordinal_position", [schema],
    )).rows.map(row => row.column_name), ["user_id", "first_observed_at"]);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    client.release();
    await pool.end();
  }
});
