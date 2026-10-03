/**
 * Manual development-only integration check against the existing upload,
 * private storage, Case File and download routes. All fixtures are synthetic
 * and are removed in finally. No workflow or real user's session is altered.
 * Run: pnpm exec tsx artifacts/api-server/scripts/verify-booking-uploads.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { getPool } from "../src/db";
import { registerRoutes } from "../src/routes/routes";
import { deletePrivateCaseFile } from "../src/services/supabase-storage";

function samplePdf() {
  const stream = "BT /F1 12 Tf 50 100 Td (Synthetic treatment chart) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

async function main() {
  assert.notEqual(process.env.NODE_ENV, "production", "Use development only");
  const pool = getPool();
  const seekerId = randomUUID(), providerUserId = randomUUID(), outsiderId = randomUUID();
  const providerId = randomUUID(), bookingId = randomUUID(), otherBookingId = randomUUID();
  const userIds = [seekerId, providerUserId, outsiderId];
  const bookingIds = [bookingId, otherBookingId];
  const app = express();
  const server = createServer(app);
  try {
    for (const [index, id] of userIds.entries()) {
      await pool.query(
        "INSERT INTO users (id,email,role,approval_status,email_verified,is_active) VALUES ($1,$2,$3,'approved',true,true)",
        [id, `upload-test-${id}@example.invalid`, index === 1 ? "provider" : "care_seeker"],
      );
    }
    await pool.query("INSERT INTO providers (id,user_id,type,name) VALUES ($1,$2,'consultant','Synthetic Upload Test')", [providerId, providerUserId]);
    for (const id of bookingIds) {
      await pool.query(
        `INSERT INTO bookings (id,user_id,provider_id,booking_type,service_id,service_name,patient_name,patient_age,amount,status,appointment_slot)
         VALUES ($1,$2,$3,'consultation',$3,'Synthetic Upload Test',$4,40,0,'booked',$5)`,
        [id, seekerId, providerId, id === bookingId ? "Synthetic Patient A" : "Synthetic Patient B", new Date(Date.now() + 86_400_000).toISOString()],
      );
    }
    // Test-local sessions still pass the real isAuthenticated database checks.
    app.use((req: any, _res, next) => {
      req.session = { userId: req.headers["x-test-user"], destroy: () => {} };
      next();
    });
    await registerRoutes(server, app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    const base = `http://127.0.0.1:${address.port}`;
    const request = async (actor: string, path: string, options: RequestInit = {}) => {
      const response = await fetch(`${base}${path}`, { ...options, headers: { "x-test-user": actor } });
      return response;
    };
    const samples = [
      {
        name: "synthetic-report.png", type: "image/png", category: "general",
        bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aegAAAABJRU5ErkJggg==", "base64"),
      },
      {
        name: "synthetic-treatment-chart.pdf", type: "application/pdf", category: "treatment_chart",
        bytes: samplePdf(),
      },
    ];
    for (const sample of samples) {
      const form = new FormData();
      form.append("file", new Blob([sample.bytes], { type: sample.type }), sample.name);
      form.append("source", "document");
      form.append("category", sample.category);
      const response = await request(seekerId, `/api/bookings/${bookingId}/case-file/attachments`, { method: "POST", body: form });
      const body = await response.json();
      assert.ok(response.ok, `Upload ${sample.name}: HTTP ${response.status}, ${JSON.stringify(body)}`);
      const row = (await pool.query("SELECT * FROM case_file_attachments WHERE booking_id=$1 AND original_filename=$2", [bookingId, sample.name])).rows[0];
      assert.ok(row?.object_path && !row.object_path.startsWith("/uploads/"), "Durable private storage path required");
      assert.equal(row.category, sample.category);
      const downloadPath = `/api/bookings/${bookingId}/case-file/attachments/${row.id}/download`;
      const download = await request(providerUserId, downloadPath);
      assert.equal(download.status, 200);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), sample.bytes);
      const signed = await request(providerUserId, `/api/bookings/${bookingId}/case-file/attachments/${row.id}/signed-url?disposition=inline`);
      assert.equal(signed.status, 200);
      const { url } = await signed.json();
      const remote = await fetch(url);
      assert.ok(remote.ok, "Private viewing URL must open");
      assert.deepEqual(Buffer.from(await remote.arrayBuffer()), sample.bytes);
      assert.equal((await request(outsiderId, downloadPath)).status, 403);
      assert.equal((await request(providerUserId, `/api/bookings/${otherBookingId}/case-file/attachments/${row.id}/download`)).status, 404);
      console.log(`PASS: ${sample.type} persists privately; assigned Provider downloads/views exact bytes; outsider and different consultation blocked.`);
    }
    const booking = (await pool.query("SELECT document_urls,treatment_chart_urls FROM bookings WHERE id=$1", [bookingId])).rows[0];
    assert.equal(booking.document_urls.length, 1);
    assert.equal(booking.treatment_chart_urls.length, 1);
    const caseFile = await request(providerUserId, `/api/bookings/${bookingId}/case-file`);
    assert.equal(caseFile.status, 200);
    const caseBody = await caseFile.json();
    assert.equal(caseBody.booking.patientName, "Synthetic Patient A");
    const timeline = await request(providerUserId, `/api/bookings/${bookingId}/case-file/messages`);
    assert.equal(timeline.status, 200);
    const { messages } = await timeline.json();
    assert.deepEqual(
      messages.map((message: any) => message.attachment?.originalFilename).sort(),
      samples.map(sample => sample.name).sort(),
    );
    assert.ok(messages.every((message: any) => message.attachment.bookingId === bookingId));
    const otherTimeline = await request(providerUserId, `/api/bookings/${otherBookingId}/case-file/messages`);
    assert.equal(otherTimeline.status, 200);
    assert.deepEqual((await otherTimeline.json()).messages, []);
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM case_file_messages WHERE booking_id=$1 AND kind='attachment'", [bookingId])).rows[0].count, 2);
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM case_file_attachments WHERE booking_id=$1", [otherBookingId])).rows[0].count, 0);
    console.log("PASS: Provider's Case File timeline lists both files for Patient A; Patient B's timeline is empty; booking report/chart URLs are linked correctly.");
  } finally {
    const objects = (await pool.query("SELECT object_path FROM case_file_attachments WHERE booking_id=ANY($1::varchar[])", [bookingIds])).rows;
    for (const row of objects) await deletePrivateCaseFile(row.object_path);
    await pool.query("DELETE FROM case_file_attachments WHERE booking_id=ANY($1::varchar[])", [bookingIds]);
    await pool.query("DELETE FROM case_file_messages WHERE booking_id=ANY($1::varchar[])", [bookingIds]);
    await pool.query("DELETE FROM bookings WHERE id=ANY($1::varchar[])", [bookingIds]);
    await pool.query("DELETE FROM providers WHERE id=$1", [providerId]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::varchar[])", [userIds]);
    server.closeAllConnections();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
    console.log("Synthetic fixtures and private test files removed.");
  }
}
// Route registration owns background workers. Exit the isolated CLI process
// after teardown rather than leaving those workers attached to the closed pool.
main().then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  process.exit(1);
});