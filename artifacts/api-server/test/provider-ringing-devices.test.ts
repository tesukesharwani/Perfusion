import assert from "node:assert/strict";
import test from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type pg from "pg";
import { canReceiveCallOnInstallation, incomingCallInstallationCondition } from "../src/services/call-installation-routing";
import { listProviderRingingDevices, resolveProviderRingingDevice, selectProviderRingingDevice } from "../src/services/provider-ringing-devices";

function databaseWithResults(results: Array<{ rows: unknown[]; rowCount?: number }>) {
  const queries: Array<{ text: string; values: unknown[] }> = [];
  const database = {
    async query(text: string, values: unknown[]) {
      queries.push({ text, values });
      const result = results.shift();
      assert.ok(result, "Unexpected database request");
      return result;
    },
  } as unknown as Pick<pg.Pool, "query">;
  return { database, queries };
}

test("lists existing registered installations without exposing push tokens", async () => {
  const fixture = databaseWithResults([
    { rows: [{ selectedInstallationId: "phone-two" }] },
    { rows: [{ installationId: "phone-one", platform: "android" }, { installationId: "phone-two", platform: "ios" }] },
  ]);
  assert.deepEqual(await listProviderRingingDevices("provider-one", fixture.database), {
    selectedInstallationId: "phone-two",
    devices: [{ installationId: "phone-one", platform: "android" }, { installationId: "phone-two", platform: "ios" }],
  });
  assert.deepEqual(fixture.queries.map(query => query.values), [["provider-one"], ["provider-one"]]);
  assert.match(fixture.queries[1].text, /GROUP BY device_id/);
  assert.doesNotMatch(fixture.queries[1].text, /SELECT token/);
});

test("selection is one atomic provider-owned preference and checks live calls", async () => {
  const fixture = databaseWithResults([{ rows: [{ id: "provider-one" }], rowCount: 1 }]);
  assert.equal(await selectProviderRingingDevice("provider-one", "phone-two", fixture.database), true);
  assert.deepEqual(fixture.queries[0].values, ["provider-one", "phone-two"]);
  assert.match(fixture.queries[0].text, /role = 'provider'/);
  assert.match(fixture.queries[0].text, /user_id = \$1 AND device_id = \$2/);
  assert.match(fixture.queries[0].text, /status IN \('ringing', 'accepted'\)/);
});

test("unavailable or another account's device cannot become selected", async () => {
  const fixture = databaseWithResults([{ rows: [], rowCount: 0 }]);
  assert.equal(await selectProviderRingingDevice("provider-one", "not-owned", fixture.database), false);
});

test("a saved device no longer registered fails closed instead of ringing others", async () => {
  const fixture = databaseWithResults([
    { rows: [{ selectedInstallationId: "phone-two" }] },
    { rows: [{ installationId: "phone-one", platform: "android" }] },
  ]);
  await assert.rejects(resolveProviderRingingDevice("provider-one", fixture.database), /selected callback device is unavailable/);
});

test("uses the persisted device and preserves legacy accounts with no selection", async () => {
  const selected = databaseWithResults([
    { rows: [{ selectedInstallationId: "phone-two" }] },
    { rows: [{ installationId: "phone-two", platform: "ios" }] },
  ]);
  assert.equal(await resolveProviderRingingDevice("provider-one", selected.database), "phone-two");
  const legacy = databaseWithResults([{ rows: [{ selectedInstallationId: null }] }, { rows: [] }]);
  assert.equal(await resolveProviderRingingDevice("provider-one", legacy.database), null);
});

test("selected providers and assigned seekers can only answer or decline on their target", () => {
  for (const callerRole of ["seeker", "provider"]) {
    const session = { callerRole, recipientInstallationId: "phone-two" };
    assert.equal(canReceiveCallOnInstallation(session, "phone-two"), true);
    assert.equal(canReceiveCallOnInstallation(session, "phone-one"), false);
    assert.equal(canReceiveCallOnInstallation(session), false);
    assert.equal(canReceiveCallOnInstallation(session, null), false);
  }
  assert.equal(canReceiveCallOnInstallation({ callerRole: "seeker", recipientInstallationId: null }), true);
  assert.equal(canReceiveCallOnInstallation({ callerRole: "provider", recipientInstallationId: null }), false);
});

test("incoming poll SQL does not widen a targeted provider call to the entire account", () => {
  const dialect = new PgDialect();
  const condition = dialect.sqlToQuery(incomingCallInstallationCondition("phone-two")!);
  assert.deepEqual(condition.params, ["provider", "phone-two"]);
  assert.match(condition.sql, /"recipient_installation_id" is null/);
  assert.match(condition.sql, /"recipient_installation_id" = \$2/);
  const unscoped = dialect.sqlToQuery(incomingCallInstallationCondition()!);
  assert.match(unscoped.sql, /"recipient_installation_id" is null/);
  assert.deepEqual(unscoped.params, ["provider"]);
});