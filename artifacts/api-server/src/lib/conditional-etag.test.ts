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

  app.get("/api/lab-tests", (_req, res) => {
    res.json([{ id: "l1", name: "CBC" }]);
  });

  // PHI routes that do NOT manually set Cache-Control must still get private, no-store by default
  app.get("/api/bookings", (_req, res) => {
    res.json([{ id: "b1", patientName: "Confidential Patient" }]);
  });

  app.get("/api/provider/bookings", (_req, res) => {
    res.json([{ id: "b2", patientName: "Confidential Patient 2" }]);
  });

  app.get("/api/billing/my-invoices", (_req, res) => {
    res.json([{ id: "inv1", totalAmount: "500.00" }]);
  });

  app.get("/api/bookings/b1/case-file", (_req, res) => {
    res.json({ booking: { id: "b1" } });
  });

  // Route with explicit custom Cache-Control (e.g. SSE stream) keeps its own header
  app.get("/api/call-events", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.send("ok");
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

test("public non-PHI catalog endpoints set private, no-cache and return HTTP 304 on matching If-None-Match", async () => {
  const { server, baseUrl } = await startServer();
  try {
    for (const path of ["/api/consultants", "/api/lab-tests"]) {
      const first = await get(`${baseUrl}${path}`);
      assert.equal(first.status, 200);
      assert.equal(first.headers["cache-control"], "private, no-cache");
      assert.ok(first.headers["etag"], `ETag header must be present on ${path}`);

      const second = await get(`${baseUrl}${path}`, {
        "If-None-Match": String(first.headers["etag"]),
      });
      assert.equal(second.status, 304);
      assert.equal(second.body, "");
    }
  } finally {
    server.close();
  }
});

test("authenticated PHI endpoints automatically default to Cache-Control: private, no-store", async () => {
  const { server, baseUrl } = await startServer();
  try {
    for (const path of [
      "/api/bookings",
      "/api/provider/bookings",
      "/api/billing/my-invoices",
      "/api/bookings/b1/case-file",
    ]) {
      const res = await get(`${baseUrl}${path}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers["cache-control"], "private, no-store", `Expected private, no-store on ${path}`);
    }
  } finally {
    server.close();
  }
});

test("route handlers that explicitly set Cache-Control preserve their own header", async () => {
  const { server, baseUrl } = await startServer();
  try {
    const res = await get(`${baseUrl}/api/call-events`);
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "no-cache");
  } finally {
    server.close();
  }
});
