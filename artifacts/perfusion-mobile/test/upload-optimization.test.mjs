import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_API_TIMEOUT_MS,
  FILE_TRANSFER_TIMEOUT_MS,
  resolveRequestTimeoutMs,
} from "../lib/request-timeout.ts";
import {
  computeResizeDimensions,
  FAST_UPLOAD_JPEG_QUALITIES,
  FAST_UPLOAD_MAX_DIMENSION,
  formatAttachmentSize,
  ORIGINAL_JPEG_QUALITIES,
} from "../lib/image-optimization-policy.ts";

test("separates normal JSON timeouts (30s) from file upload/download timeouts (150s)", () => {
  assert.equal(resolveRequestTimeoutMs("/api/bookings"), DEFAULT_API_TIMEOUT_MS);
  assert.equal(resolveRequestTimeoutMs("/api/consultants"), 30_000);

  assert.equal(resolveRequestTimeoutMs("/api/upload/document"), FILE_TRANSFER_TIMEOUT_MS);
  assert.equal(
    resolveRequestTimeoutMs("/api/bookings/123/case-file/attachments"),
    FILE_TRANSFER_TIMEOUT_MS,
  );
  assert.equal(
    resolveRequestTimeoutMs("/api/bookings/123/prescription/download"),
    FILE_TRANSFER_TIMEOUT_MS,
  );
  assert.equal(
    resolveRequestTimeoutMs("/api/bookings/123/prescription-pdf"),
    FILE_TRANSFER_TIMEOUT_MS,
  );
  assert.equal(resolveRequestTimeoutMs("/api/bookings", {}, 45_000), 45_000);
});

test("fast-upload resize downscales large images proportionally and never upscales", () => {
  assert.deepEqual(computeResizeDimensions(4000, 3000), { width: 2048, height: 1536 });
  assert.deepEqual(computeResizeDimensions(3000, 4000), { width: 1536, height: 2048 });
  assert.equal(computeResizeDimensions(1600, 1200), null);
  assert.equal(computeResizeDimensions(2048, 1536), null);
  assert.equal(computeResizeDimensions(0, 1000), null);
  assert.equal(FAST_UPLOAD_MAX_DIMENSION, 2048);
});

test("preserves original diagnostic quality settings and valid fast-upload JPEG range", () => {
  assert.deepEqual([...ORIGINAL_JPEG_QUALITIES], [0.98, 0.96, 0.94]);
  for (const q of FAST_UPLOAD_JPEG_QUALITIES) {
    assert.ok(q >= 0.8 && q <= 0.85, `Expected fast JPEG quality in 0.80-0.85, got ${q}`);
  }
  assert.equal(formatAttachmentSize(512), "512 B");
  assert.equal(formatAttachmentSize(420 * 1024), "420 KB");
  assert.equal(formatAttachmentSize(2.5 * 1024 * 1024), "2.5 MB");
});
