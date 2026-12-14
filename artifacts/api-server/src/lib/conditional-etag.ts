import type { RequestHandler } from "express";

/**
 * Non-PHI public/catalog GET endpoints that are safe for private client ETag
 * revalidation (Cache-Control: private, no-cache -> client sends If-None-Match
 * and receives HTTP 304 Not Modified when unchanged, without ever exposing data
 * to public/shared caches).
 *
 * All other /api/* routes (including authenticated PHI endpoints such as
 * /api/bookings, /api/provider/bookings, /api/billing/*, /api/bookings/:id/case-file*,
 * /api/patients*, and /api/user/dashboard) receive a default
 * Cache-Control: private, no-store header so browsers and proxies never cache
 * sensitive patient or clinical data. Route handlers that explicitly set their
 * own Cache-Control header (such as SSE streams or public consultant assets)
 * remain free to override the default.
 */
const CATALOG_REVALIDATE_PATHS = new Set([
  "/api/consultants",
  "/api/lab-tests",
  "/api/radiology-modalities",
]);

export const conditionalCatalogCacheMiddleware: RequestHandler = (req, res, next) => {
  if (!req.path.startsWith("/api/")) {
    return next();
  }

  if (req.method === "GET" && CATALOG_REVALIDATE_PATHS.has(req.path)) {
    const existing = String(res.getHeader("Cache-Control") || "");
    if (!existing.includes("no-store")) {
      res.setHeader("Cache-Control", "private, no-cache");
    }
    return next();
  }

  if (!res.getHeader("Cache-Control")) {
    res.setHeader("Cache-Control", "private, no-store");
  }
  next();
};
