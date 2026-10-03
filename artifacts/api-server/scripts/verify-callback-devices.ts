/**
 * Development-only API/DB regression. Synthetic accounts/bookings only;
 * no push tokens, voice calls, or real users are used. Fixtures are cleaned.
 * Run: pnpm exec tsx artifacts/api-server/scripts/verify-callback-devices.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { createServer } from "node:http";
import { getPool } from "../src/db";
import { registerRoutes } from "../src/routes/routes";
import { ensureActiveCallbackDeviceSchema } from "../src/services/consultation-callback-devices";

async function main() {
  assert.notEqual(process.env.NODE_ENV, "production");
  const pool = getPool();
  await ensureActiveCallbackDeviceSchema();
  const userId = randomUUID(), outsiderId = randomUUID();
  const users = [userId, outsiderId], bookingIds: string[] = [];
  const app = express();
  const server = createServer(app);
  try {
    for (const id of users) await pool.query(
      "INSERT INTO users (id,email,role,approval_status,email_verified,is_active) VALUES ($1,$2,'care_seeker','approved',true,true)",
      [id, `callback-test-${id}@example.invalid`],
    );
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.session = { userId: req.headers["x-test-user"], destroy: () => {} };
      next();
    });
    await registerRoutes(server, app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/profile/callback-devices`;
    const request = async (path = "", method = "GET", body?: object, actor = userId) => {
      const response = await fetch(base + path, {
        method, headers: { "x-test-user": actor, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    };
    const create = async (name: string, installationId?: string) => {
      const response = await request("", "POST", {
        staffName: `Synthetic ${name}`, deviceName: name, phoneNumber: "+910000000001",
        ...(installationId ? { installationId } : {}),
      });
      assert.equal(response.status, 201, JSON.stringify(response.body));
      return response.body;
    };
    const installation = `test-installation-${randomUUID()}`;
    const a = await create("Phone A", installation);
    assert.equal((await request("", "POST", {
      staffName: "Different name", deviceName: "Different label", phoneNumber: "+910000000002", installationId: installation,
    })).status, 409);
    const b = await create("Phone B");
    assert.equal(b.installationId, null);
    const c = await create("Phone C", `test-installation-${randomUUID()}`);
    assert.equal((await request()).body.length, 3);
    assert.equal((await request(`/${b.id}`, "PATCH", { phoneNumber: "+910000000003" })).status, 200);
    assert.equal((await request(`/${c.id}`, "PATCH", { isActive: true }, outsiderId)).status, 404);
    assert.equal((await request(`/${c.id}`, "DELETE", undefined, outsiderId)).status, 404);

    const fixtures = [
      ["booked", -1], ["paused", -2], ["booked", 24], ["completed", -1], ["booked", -30],
    ] as const;
    for (const [status, hours] of fixtures) {
      const id = randomUUID(); bookingIds.push(id);
      await pool.query(
        `INSERT INTO bookings (id,user_id,booking_type,service_id,service_name,patient_name,patient_age,amount,status,appointment_slot,
          callback_device_id,callback_device_confirmed_at)
         VALUES ($1,$2,'consultation','synthetic','Synthetic callback test','Synthetic Patient',40,0,$3,$4,$5,now())`,
        [id, userId, status, new Date(Date.now() + hours * 3600_000).toISOString(), a.id],
      );
    }
    const outsiderBookingId = randomUUID();
    bookingIds.push(outsiderBookingId);
    await pool.query(
      `INSERT INTO bookings (id,user_id,booking_type,service_id,service_name,patient_name,patient_age,amount,status,appointment_slot)
       VALUES ($1,$2,'consultation','synthetic','Synthetic callback test','Synthetic outsider patient',40,0,'booked',$3)`,
      [outsiderBookingId, outsiderId, new Date(Date.now() - 3600_000).toISOString()],
    );
    const snapshotBookings = async () => (await pool.query(
      "SELECT * FROM bookings WHERE id=ANY($1::varchar[]) ORDER BY id", [bookingIds],
    )).rows;
    const originalBookings = await snapshotBookings();
    const selected = await request(`/${c.id}`, "PATCH", { isActive: true });
    assert.equal(selected.status, 200, JSON.stringify(selected.body));
    assert.equal(selected.body.isActive, true);
    const assertAssignments = async (activeId: string) => {
      assert.deepEqual(await snapshotBookings(), originalBookings,
        "Changing the default must not modify any existing booking, including callback assignment and reminder timestamps");
      const { rows } = await pool.query(
        `SELECT b.id, d.installation_id FROM bookings b
         JOIN consultation_callback_devices d ON d.id = b.callback_device_id AND d.user_id = b.user_id
         WHERE b.id=ANY($1::varchar[]) ORDER BY b.id`, [bookingIds],
      );
      assert.equal(rows.length, fixtures.length);
      assert.ok(rows.every(row => row.installation_id === installation),
        "Existing consultations must still resolve to Phone A's installation");
      const directory = (await request()).body;
      assert.equal(directory.filter((device: any) => device.isActive).length, 1);
      assert.equal(directory.find((device: any) => device.isActive).id, activeId);
    };
    await assertAssignments(c.id);
    assert.equal((await request(`/${a.id}`, "DELETE")).status, 409);
    assert.equal((await request(`/${c.id}`, "PATCH", { installationId: null })).status, 409);
    assert.equal((await request(`/${b.id}`, "PATCH", { isActive: true })).status, 400);
    await assertAssignments(c.id); // failed selection rolled back
    const blockedMove = await request(`/${b.id}`, "PATCH", { isActive: true, installationId: installation });
    assert.equal(blockedMove.status, 409, JSON.stringify(blockedMove.body));
    await assertAssignments(c.id);
    const linked = await request(`/${b.id}`, "PATCH", {
      isActive: true, installationId: `test-installation-${randomUUID()}`,
    });
    assert.equal(linked.status, 200, JSON.stringify(linked.body));
    await assertAssignments(b.id);
    const directory = (await request()).body;
    assert.equal(directory.find((device: any) => device.id === a.id).installationId, installation);
    assert.ok(directory.find((device: any) => device.id === b.id).installationId);
    assert.equal((await request(`/${c.id}`, "PATCH", { installationId: installation })).status, 409);
    await assertAssignments(b.id);
    assert.equal((await request(`/${a.id}`, "DELETE")).status, 409);
    const disposable = await create("Disposable Phone");
    assert.equal((await request(`/${disposable.id}`, "DELETE")).status, 204);
    assert.equal((await request()).body.some((device: any) => device.id === disposable.id), false);
    // The same index still rejects clones after an intentional registration move.
    assert.equal((await request("", "POST", { deviceName: "Clone", phoneNumber: "+910000000004", installationId: installation })).status, 409);
    const simultaneous = await Promise.all([
      request(`/${b.id}`, "PATCH", { isActive: true }),
      request(`/${c.id}`, "PATCH", { isActive: true }),
    ]);
    assert.ok(simultaneous.every(response => response.status === 200));
    const activeId = (await request()).body.find((device: any) => device.isActive).id;
    await assertAssignments(activeId);
    console.log("PASS: future-only default changes preserve every booking field and assigned ringing installation; unsafe registration moves roll back; duplicate protection, edits, archive guards, concurrent default selection, and cross-account denial.");
  } finally {
    await pool.query("DELETE FROM bookings WHERE id=ANY($1::varchar[])", [bookingIds]);
    await pool.query("DELETE FROM consultation_callback_devices WHERE user_id=ANY($1::varchar[])", [users]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::varchar[])", [users]);
    server.closeAllConnections();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
    console.log("Synthetic callback fixtures removed.");
  }
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });