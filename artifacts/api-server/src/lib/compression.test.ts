import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import zlib from "node:zlib";
import express from "express";
import { createResponseCompressionMiddleware } from "./compression";

function startTestServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const app = express();
  app.use(createResponseCompressionMiddleware());

  app.get("/api/test-json", (_req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      items: Array.from({ length: 40 }, (_, i) => ({
        id: `booking-${i}`,
        patientName: `Patient ${i}`,
        clinicalSummary: "Post-operative cardiac monitoring and routine follow-up summary.",
      })),
    });
  });

  app.get("/api/call-events", (_req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.write("data: " + JSON.stringify({ type: "ping", pad: "x".repeat(2048) }) + "\n\n");
    res.end();
  });

  app.get("/api/case-file-events", (_req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.write("data: " + JSON.stringify({ type: "update", pad: "x".repeat(2048) }) + "\n\n");
    res.end();
  });

  app.get("/api/test-pdf", (_req, res) => {
    res.setHeader("Content-Type", "application/pdf");
    res.send(Buffer.alloc(4096, 0x25));
  });

  app.get("/api/test-image", (_req, res) => {
    res.setHeader("Content-Type", "image/jpeg");
    res.send(Buffer.alloc(4096, 0xff));
  });

  app.get("/api/test-video", (_req, res) => {
    res.setHeader("Content-Type", "video/mp4");
    res.send(Buffer.alloc(4096, 0x00));
  });

  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      assert(address && typeof address !== "string");
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

function rawRequest(
  baseUrl: string,
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.get(`${baseUrl}${path}`, { headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on("error", reject);
  });
}

test("compresses JSON with Brotli and gzip while preserving Cache-Control: private, no-store", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const plain = await rawRequest(baseUrl, "/api/test-json", { "Accept-Encoding": "identity" });
    assert.equal(plain.status, 200);
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(plain.headers["cache-control"], "private, no-store");

    const gzipRes = await rawRequest(baseUrl, "/api/test-json", { "Accept-Encoding": "gzip" });
    assert.equal(gzipRes.status, 200);
    assert.equal(gzipRes.headers["content-encoding"], "gzip");
    assert.equal(gzipRes.headers["cache-control"], "private, no-store");
    assert.ok(gzipRes.body.length < plain.body.length);
    assert.deepEqual(JSON.parse(zlib.gunzipSync(gzipRes.body).toString("utf8")), JSON.parse(plain.body.toString("utf8")));

    const brRes = await rawRequest(baseUrl, "/api/test-json", { "Accept-Encoding": "br, gzip" });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers["content-encoding"], "br");
    assert.equal(brRes.headers["cache-control"], "private, no-store");
    assert.ok(brRes.body.length < plain.body.length);
    assert.deepEqual(JSON.parse(zlib.brotliDecompressSync(brRes.body).toString("utf8")), JSON.parse(plain.body.toString("utf8")));
  } finally {
    server.close();
  }
});

test("excludes SSE endpoints (/api/call-events and /api/case-file-events) from compression", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    for (const ssePath of ["/api/call-events", "/api/case-file-events"]) {
      const res = await rawRequest(baseUrl, ssePath, {
        "Accept-Encoding": "br, gzip",
        Accept: "text/event-stream",
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers["content-encoding"], undefined, `${ssePath} must not be compressed`);
      assert.match(String(res.headers["content-type"]), /^text\/event-stream/i);
    }
  } finally {
    server.close();
  }
});

test("excludes already-compressed binary responses (PDF, JPEG, MP4) and honors x-no-compression", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    for (const path of ["/api/test-pdf", "/api/test-image", "/api/test-video"]) {
      const res = await rawRequest(baseUrl, path, { "Accept-Encoding": "br, gzip" });
      assert.equal(res.status, 200);
      assert.equal(res.headers["content-encoding"], undefined, `${path} must not be compressed`);
    }

    const optOut = await rawRequest(baseUrl, "/api/test-json", {
      "Accept-Encoding": "br, gzip",
      "x-no-compression": "1",
    });
    assert.equal(optOut.status, 200);
    assert.equal(optOut.headers["content-encoding"], undefined);
  } finally {
    server.close();
  }
});
