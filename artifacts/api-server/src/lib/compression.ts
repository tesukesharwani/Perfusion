import compression from "compression";
import type { Request, Response } from "express";

const SSE_PATHS = new Set(["/api/call-events", "/api/case-file-events"]);

const BINARY_PATH_PATTERN =
  /^\/api\/uploads\/|\/download$|\/prescription-pdf$|\/receipt$|\/list-assets\//i;

const COMPRESSIBLE_MIME_PATTERN =
  /^(?:application\/(?:json|[^;\s]+\+json|javascript|xml|xhtml\+xml)|text\/(?!event-stream\b)[^;\s]+|image\/svg\+xml)(?:\s*;|$)/i;

const EXCLUDED_BINARY_MIME_PATTERN =
  /^(?:image\/(?!svg\+xml\b)|video\/|audio\/|font\/|application\/(?:pdf|zip|gzip|x-gzip|x-bzip2|x-7z-compressed|x-rar-compressed|octet-stream|wasm))/i;

function normalizePath(req: Request): string {
  const raw = req.path || req.originalUrl || "";
  return raw.split("?")[0] || "";
}

/**
 * Compress JSON and text API responses while strictly excluding:
 * - Server-Sent Events (/api/call-events, /api/case-file-events, text/event-stream)
 * - Already-compressed binary files (images, PDFs, videos, audio, archives)
 * - Explicit opt-out via x-no-compression
 */
export function shouldCompressResponse(req: Request, res: Response): boolean {
  if (req.headers["x-no-compression"]) {
    return false;
  }

  const pathname = normalizePath(req);
  if (SSE_PATHS.has(pathname) || BINARY_PATH_PATTERN.test(pathname)) {
    return false;
  }

  const accept = String(req.headers["accept"] || "");
  if (accept.toLowerCase().includes("text/event-stream")) {
    return false;
  }

  const contentType = String(res.getHeader("Content-Type") || "").trim();
  if (!contentType) {
    return false;
  }
  if (/^text\/event-stream(?:\s*;|$)/i.test(contentType)) {
    return false;
  }
  if (EXCLUDED_BINARY_MIME_PATTERN.test(contentType)) {
    return false;
  }
  if (!COMPRESSIBLE_MIME_PATTERN.test(contentType)) {
    return false;
  }

  return compression.filter(req, res);
}

export function createResponseCompressionMiddleware() {
  return compression({
    threshold: 1024,
    filter: shouldCompressResponse,
  });
}
