import type { RequestHandler } from "express";

/**
 * Non-PHI public/catalog GET endpoints that are safe for private client ETag
 * revalidation (Cache-Control: private, no-cache -> client sends If-None-Match
 * and receives HTTP 304 Not Modified when unchanged, without ever exposing data
 * to public/shared caches).
 *
 * Patient/clinical PHI endpoints are strictly excluded and keep
 * Cache-Control: private, no-store.
 */
const CATALOG_REVALIDATE_PATHS = new Set([
  "/api/consultants",
  "/api/lab-tests",
  "/api/radiology-modalities",
]);

export const conditionalCatalogCacheMiddleware: RequestHandler = (req, res, next) => {
  if (req.method === "GET" && CATALOG_REVALIDATE_PATHS.has(req.path)) {
    // Only set if the route itself does not explicitly require no-store.
    const existing = String(res.getHeader("Cache-Control") || "");
    if (!existing.includes("no-store")) {
      res.setHeader("Cache-Control", "private, no-cache");
    }
  }
  next();
};
