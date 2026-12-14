import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { conditionalCatalogCacheMiddleware } from "./conditional-etag";

function startServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const app = express();
  app.use(conditionalCatalogCacheMiddleware);

  app.get("/api/consultants", (_req, res) => {
    res.json([{ id: "c1", name: "Dr. Rao" }]);
  });

  app.get("/api/bookings", (_req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.json([{ id: "b1", patientName: "Confidential Patient" }]);
  });

  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      assert(addr && typeof addr !== "string");
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function get(url: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
  });
}

test("catalog endpoint sets private, no-cache and returns HTTP 304 on matching If-None-Match", async () => {
  const { server, baseUrl } = await startServer();
  try {
    const first = await get(`${baseUrl}/api/consultants`);
    assert.equal(first.status, 200);
    assert.equal(first.headers["cache-control"], "private, no-cache");
    assert.ok(first.headers["etag"], "ETag header must be present");

    const second = await get(`${baseUrl}/api/consultants`, {
      "If-None-Match": String(first.headers["etag"]),
    });
    assert.equal(second.status, 304);
    assert.equal(second.body, "");
  } finally {
    server.close();
  }
});

test("PHI endpoint strictly preserves Cache-Control: private, no-store", async () => {
  const { server, baseUrl } = await startServer();
  try {
    const res = await get(`${baseUrl}/api/bookings`);
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "private, no-store");
  } finally {
    server.close();
  }
});
