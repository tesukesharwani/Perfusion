import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { getPool } from "../db";
import { ensureMobileAccessSchema, recordMobileAccess, withAdminMobileAccess } from "./mobile-access";

test("PostgreSQL concurrent and repeated acknowledgments preserve one server timestamp", async () => {
  const pool = getPool();
  // Isolated disposable schema: never backfill or modify application accounts.
  const schema = `mobile_access_test_${randomUUID().replaceAll("-", "")}`;
  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`CREATE TABLE "${schema}".users (id varchar PRIMARY KEY)`);
    const scoped = {
      query: (sql: string, values?: unknown[]) => pool.query(
        sql.replaceAll("seeker_mobile_access", `"${schema}".seeker_mobile_access`)
          .replace("REFERENCES users", `REFERENCES "${schema}".users`), values,
      ),
    } as any;
    await ensureMobileAccessSchema(scoped);
    await ensureMobileAccessSchema(scoped);
    await client.query(`INSERT INTO "${schema}".users (id) VALUES ('synthetic-seeker')`);
    const before = (await client.query("SELECT clock_timestamp() AS now")).rows[0].now;
    await Promise.all(Array.from({ length: 24 }, () => recordMobileAccess(scoped, "synthetic-seeker")));
    const first = (await withAdminMobileAccess(scoped, [{id: "synthetic-seeker", role: "care_seeker"}]))[0].firstMobileAccessAt;
    const after = (await client.query("SELECT clock_timestamp() AS now")).rows[0].now;
    assert.ok(first);
    assert.ok(new Date(first).getTime() >= before.getTime());
    assert.ok(new Date(first).getTime() <= after.getTime());
    await new Promise(resolve => setTimeout(resolve, 20));
    await recordMobileAccess(scoped, "synthetic-seeker");
    const again = (await withAdminMobileAccess(scoped, [{id: "synthetic-seeker", role: "care_seeker"}]))[0].firstMobileAccessAt;
    assert.equal(again, first);
    assert.equal((await client.query(`SELECT count(*)::int AS count FROM "${schema}".seeker_mobile_access`)).rows[0].count, 1);
    const columns = (await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'seeker_mobile_access' ORDER BY ordinal_position", [schema],
    )).rows.map(row => row.column_name);
    assert.deepEqual(columns, ["user_id", "first_observed_at"]);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    client.release();
    await pool.end();
  }
});
