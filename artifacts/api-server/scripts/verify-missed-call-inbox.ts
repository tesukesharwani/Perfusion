/**
 * Development-only regression: actual missed-call generation and API retrieval.
 * Only isolated synthetic call sessions are expired; no calls/pushes are sent.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { createServer } from "node:http";
import { getPool } from "../src/db";
import { storage } from "../src/storage";
import { registerRoutes } from "../src/routes/routes";

async function main() {
  assert.notEqual(process.env.NODE_ENV, "production");
  const pool = getPool();
  const recipient = randomUUID(), caller = randomUUID(), outsider = randomUUID();
  const users = [recipient, caller, outsider], bookings: string[] = [];
  const installation = `synthetic-installation-${randomUUID()}`;
  const app = express(), server = createServer(app);
  try {
    for (const id of users) await pool.query(
      "INSERT INTO users (id,email,role,approval_status,email_verified,is_active) VALUES ($1,$2,$3,'approved',true,true)",
      [id, `missed-test-${id}@example.invalid`, id === caller ? "provider" : "care_seeker"],
    );
    app.use(express.json());
    app.use((req: any, _res, next) => { req.session = { userId: req.headers["x-test-user"] }; next(); });
    await registerRoutes(server, app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const request = async (path = "/api/call/missed", actor = recipient, method = "GET", body?: object) => {
      const response = await fetch(origin + path, {
        method, headers: { "x-test-user": actor, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json() };
    };
    const scoped = `/api/call/missed?installationId=${installation}`;
    assert.deepEqual((await request(scoped)).body, { items: [], unreadCount: 0 });
    const call = async (status: "ringing" | "declined" | "ended", targetInstallation = installation, self = false) => {
      const bookingId = randomUUID(); bookings.push(bookingId);
      // Future booking keeps live appointment schedulers away from test fixtures.
      await pool.query(
        `INSERT INTO bookings (id,user_id,booking_type,service_id,service_name,patient_name,patient_age,amount,status,appointment_slot,reminder_fired_at)
         VALUES ($1,$2,'consultation','synthetic','Synthetic specialty','Synthetic Patient',40,0,'booked',$3,now())`,
        [bookingId, recipient, new Date(Date.now() + 86400_000).toISOString()],
      );
      const generation = randomUUID();
      await pool.query(
        `INSERT INTO call_sessions (booking_id,caller_id,caller_name,caller_role,call_type,video_room_url,service_name,status,expires_at,
          session_generation,recipient_user_id,recipient_installation_id)
         VALUES ($1,$2,'Synthetic Doctor','provider','video','synthetic-test://room','Synthetic specialty',$3,now()-interval '1 second',$4,$5,$6)`,
        [bookingId, self ? recipient : caller, status, generation, recipient, targetInstallation],
      );
      await storage.expireDueRingingCallSessions(50, bookingId);
      return generation;
    };
    const first = await call("ringing");
    const one = await request(scoped);
    assert.equal(one.status, 200);
    assert.equal(one.body.items.length, 1);
    assert.equal(one.body.unreadCount, 1);
    assert.equal(one.body.items[0].id, first);
    assert.ok(!Number.isNaN(Date.parse(one.body.items[0].createdAt)));
    assert.equal(one.body.items[0].callerName, "Synthetic Doctor");
    const second = await call("ringing");
    await storage.expireDueRingingCallSessions(50, bookings[0]); // idempotent
    await call("declined"); await call("ended");
    await call("ringing", "another-installation");
    await call("ringing", installation, true);
    assert.equal((await request(scoped)).body.items.length, 2);
    assert.equal((await request(scoped)).body.unreadCount, 2);
    assert.equal((await request(scoped, caller)).body.items.length, 0);
    assert.equal((await request(scoped, outsider)).body.items.length, 0);
    const readPath = `/api/call/missed/${first}/read`;
    assert.equal((await request(readPath, outsider, "POST", { installationId: installation })).status, 404);
    assert.equal((await request(readPath, recipient, "POST", { installationId: "wrong-installation" })).status, 404);
    assert.equal((await request(readPath, recipient, "POST", { installationId: installation })).status, 200);
    const read = (await request(scoped)).body;
    assert.equal(read.unreadCount, 1);
    assert.ok(read.items.find((item: any) => item.id === first).readAt);
    assert.equal(read.items.find((item: any) => item.id === second).readAt, null);
    assert.equal((await request("/api/callback-device/reminders")).status, 200);
    console.log("PASS: zero/one/multiple real timeout-generated inbox records; timestamps; read state; recipient/installation isolation; duplicate, declined, cancelled and self-call exclusion; existing reminder endpoint.");
  } finally {
    await pool.query("DELETE FROM missed_call_notifications WHERE recipient_user_id=ANY($1::varchar[])", [users]);
    await pool.query("DELETE FROM call_sessions WHERE booking_id=ANY($1::varchar[])", [bookings]);
    await pool.query("DELETE FROM bookings WHERE id=ANY($1::varchar[])", [bookings]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::varchar[])", [users]);
    server.closeAllConnections();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
    console.log("Synthetic missed-call fixtures removed.");
  }
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });