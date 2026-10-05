import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  installationBelongsToOtherAccount,
  registerCallbackDevice,
} from "../src/services/consultation-callback-devices";

type Device = {
  id: string;
  userId: string;
  staffName: string | null;
  deviceName: string;
  phoneNumber: string;
  installationId: string | null;
  archived: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function fixture(initial: Device[] = []) {
  const devices = initial.map((device) => ({ ...device }));
  const queries: string[] = [];
  let released = 0;
  let accountQueue = Promise.resolve();
  let unlockAccount = () => {};
  const client = {
    async query(sql: string, params: unknown[] = []) {
      queries.push(sql);
      if (sql === "COMMIT" || sql === "ROLLBACK") {
        unlockAccount();
        return { rows: [] };
      }
      if (sql === "BEGIN" || sql.includes("pg_advisory_xact_lock")) {
        return { rows: [] };
      }
      if (sql.startsWith("SELECT id FROM users")) {
        const previous = accountQueue;
        let release = () => {};
        accountQueue = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        unlockAccount = release;
        return { rows: [{ id: params[0] }] };
      }
      if (sql.startsWith("UPDATE consultation_callback_devices SET installation_id = NULL")) {
        for (const device of devices) {
          if (device.userId === params[0] && device.installationId === params[1] && device.archived) {
            device.installationId = null;
          }
        }
        return { rows: [] };
      }
      if (sql.includes("AND user_id <> $2")) {
        return { rows: devices.some((d) =>
          !d.archived && d.installationId === params[0] && d.userId !== params[1]) ? [{ one: 1 }] : [] };
      }
      if (sql.includes("AND installation_id IS NULL AND archived_at IS NULL")) {
        return { rows: devices.filter((d) => !d.archived && d.userId === params[0] &&
          d.installationId === null && d.staffName === params[1] &&
          d.deviceName === params[2] && d.phoneNumber === params[3]).slice(0, 1) };
      }
      if (sql.startsWith("SELECT id, staff_name") && sql.includes("installation_id = $2")) {
        return { rows: devices.filter((d) =>
          !d.archived && d.userId === params[0] && d.installationId === params[1]) };
      }
      if (sql.startsWith("INSERT INTO consultation_callback_devices")) {
        const [userId, staffName, deviceName, phoneNumber, installationId] = params as
          [string, string | null, string, string, string | null];
        if (installationId && devices.some((d) =>
          d.userId === userId && d.installationId === installationId)) {
          throw Object.assign(new Error("unique constraint"), { code: "23505" });
        }
        const device = {
          id: `device-${devices.length + 1}`, userId, staffName, deviceName, phoneNumber,
          installationId, archived: false, isActive: false,
          createdAt: new Date(), updatedAt: new Date(),
        };
        devices.push(device);
        return { rows: [device] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() { released++; },
  } as unknown as PoolClient;
  const database = { async connect() { return client; } } as unknown as Pick<Pool, "connect">;
  return { database, client, devices, queries, get released() { return released; } };
}

const details = { staffName: "Duty nurse", deviceName: "Ward phone", phoneNumber: "+919876543210" };

test("new installation succeeds; identical retry returns the same row without an insert", async () => {
  const f = fixture();
  const input = { ...details, installationId: "browser-one" };
  const first = await registerCallbackDevice("seeker-one", input, f.database);
  const second = await registerCallbackDevice("seeker-one", input, f.database);
  assert.equal(first.kind, "created");
  assert.equal(second.kind, "existing");
  assert.equal(second.device?.id, first.device?.id);
  assert.equal(f.devices.length, 1);
  assert.equal(f.queries.filter((sql) => sql.startsWith("INSERT INTO")).length, 1);
  assert.equal(f.released, 2);
});

test("two near-simultaneous registrations serialize and create only one row", async () => {
  const f = fixture();
  const input = { ...details, installationId: "browser-one" };
  const results = await Promise.all([
    registerCallbackDevice("seeker-one", input, f.database),
    registerCallbackDevice("seeker-one", input, f.database),
  ]);
  assert.deepEqual(results.map((result) => result.kind).sort(), ["created", "existing"]);
  assert.equal(f.devices.length, 1);
});

test("new details on an owned installation do not overwrite the existing pair or booking identity", async () => {
  const f = fixture();
  const input = { ...details, installationId: "browser-one" };
  const first = await registerCallbackDevice("seeker-one", input, f.database);
  const changed = await registerCallbackDevice("seeker-one", { ...input, staffName: "Other nurse" }, f.database);
  assert.equal(changed.kind, "different_details");
  assert.equal(f.devices.length, 1);
  assert.equal(f.devices[0].id, first.device?.id);
  assert.equal(f.devices[0].staffName, details.staffName);
  const otherPhone = await registerCallbackDevice("seeker-one", { ...details, installationId: "browser-two" }, f.database);
  assert.equal(otherPhone.kind, "created");
  assert.equal(f.devices.length, 2);
});

test("different Seeker cannot claim an existing installation, including during a link check", async () => {
  const f = fixture();
  const input = { ...details, installationId: "shared-browser" };
  await registerCallbackDevice("seeker-one", input, f.database);
  const denied = await registerCallbackDevice("seeker-two", input, f.database);
  assert.equal(denied.kind, "other_account");
  assert.equal(await installationBelongsToOtherAccount(f.client, "seeker-two", "shared-browser"), true);
  assert.equal(f.devices.length, 1);
  assert.ok(f.queries.some((sql) => sql.includes("pg_advisory_xact_lock")));
  assert.ok(f.queries.some((sql) => sql === "ROLLBACK"));
});

test("archived link does not block registration but remains as a historical row", async () => {
  const f = fixture();
  const input = { ...details, installationId: "browser-one" };
  await registerCallbackDevice("seeker-one", input, f.database);
  f.devices[0].archived = true;
  const registration = await registerCallbackDevice("seeker-one", input, f.database);
  assert.equal(registration.kind, "created");
  assert.equal(f.devices.length, 2);
  assert.equal(f.devices[0].installationId, null);
  assert.equal(f.devices[0].archived, true);
});

test("unlinked staff pair retries do not duplicate and another unlinked pair is independent", async () => {
  const f = fixture();
  const first = await registerCallbackDevice("seeker-one", details, f.database);
  const retry = await registerCallbackDevice("seeker-one", details, f.database);
  const another = await registerCallbackDevice("seeker-one", { ...details, staffName: "Other nurse" }, f.database);
  assert.equal(first.kind, "created");
  assert.equal(retry.kind, "existing");
  assert.equal(another.kind, "created");
  assert.equal(f.devices.length, 2);
});
