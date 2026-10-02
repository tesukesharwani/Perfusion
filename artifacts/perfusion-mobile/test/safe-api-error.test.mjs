import assert from "node:assert/strict";
import test from "node:test";

import { safeApiErrorMessage } from "../lib/safe-api-error.ts";

test("keeps short, user-facing API validation messages", () => {
  assert.equal(safeApiErrorMessage("That slot is no longer available.", "Try again."), "That slot is no longer available.");
});

test("hides raw JSON, database details, traces, and HTML error responses", () => {
  const fallback = "The document could not be attached.";
  for (const message of [
    '{"error":"SQLSTATE 23505"}',
    "Error: INSERT INTO bookings failed",
    'column patient_name does not exist',
    'duplicate key value violates unique constraint "bookings_pkey"',
    "at createBooking (/home/runner/workspace/node_modules/db/index.js:1:2)",
    "<!doctype html><html><body>Internal Server Error</body></html>",
    "x".repeat(241),
  ]) {
    assert.equal(safeApiErrorMessage(message, fallback), fallback);
  }
});

test("does not render non-string response values", () => {
  assert.equal(safeApiErrorMessage({ error: "secret" }, "Try again."), "Try again.");
  assert.equal(safeApiErrorMessage(null, "Try again."), "Try again.");
});