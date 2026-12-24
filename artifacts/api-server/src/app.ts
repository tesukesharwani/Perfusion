import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "path";
import fs from "fs";
import { setupAuth } from "./auth";
import { createResponseCompressionMiddleware } from "./lib/compression";
import { conditionalCatalogCacheMiddleware } from "./lib/conditional-etag";
import { logger } from "./lib/logger";
import healthRouter from "./routes/health";
import { registerPlatformAccessRoutes } from "./services/platform-access";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

function buildAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>([
    "https://perfusionhealth.com",
    "https://www.perfusionhealth.com",
    "https://perfusionhealth.in",
    "https://www.perfusionhealth.in",
  ]);
  const replitDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
  if (replitDomain) {
    allowed.add(`https://${replitDomain.replace(/^https?:\/\//i, "")}`);
  }
  const replitDomains = process.env.REPLIT_DOMAINS?.split(",") || [];
  for (const raw of replitDomains) {
    const cleaned = raw.trim().replace(/^https?:\/\//i, "");
    if (cleaned) allowed.add(`https://${cleaned}`);
  }
  const customOrigins = process.env.CORS_ALLOWED_ORIGINS?.split(",") || [];
  for (const raw of customOrigins) {
    const cleaned = raw.trim();
    if (cleaned) allowed.add(cleaned);
  }
  return allowed;
}

const allowedCorsOrigins = buildAllowedCorsOrigins();

app.use(cors({
  origin(origin, callback) {
    // Allow non-browser / native mobile clients (iOS & Android fetch send no Origin)
    if (!origin) return callback(null, true);
    if (allowedCorsOrigins.has(origin)) return callback(null, true);
    if (process.env.NODE_ENV !== "production" && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Origin not allowed by CORS"));
  },
  credentials: true,
}));

app.use(createResponseCompressionMiddleware());
app.use(conditionalCatalogCacheMiddleware);

// Parse JSON with rawBody capture for webhook verification
declare module "http" {
  interface IncomingMessage {
    rawBody?: Buffer;
  }
}

app.use(
  express.json({
    limit: "10mb",
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: false }));

// Serve uploaded files
const uploadsReportsDir = path.join(process.cwd(), "uploads", "reports");
const uploadsDocsDir = path.join(process.cwd(), "uploads", "documents");
const uploadsPrescriptionsDir = path.join(process.cwd(), "uploads", "prescriptions");
const uploadsPhotosDir = path.join(process.cwd(), "uploads", "consultant-photos");
const uploadsSignaturesDir = path.join(process.cwd(), "uploads", "consultant-signatures");
const uploadsCallDocsDir = path.join(process.cwd(), "uploads", "call-documents");
fs.mkdirSync(uploadsReportsDir, { recursive: true });
fs.mkdirSync(uploadsDocsDir, { recursive: true });
fs.mkdirSync(uploadsPrescriptionsDir, { recursive: true });
fs.mkdirSync(uploadsPhotosDir, { recursive: true });
fs.mkdirSync(uploadsSignaturesDir, { recursive: true });
fs.mkdirSync(uploadsCallDocsDir, { recursive: true });
app.use("/api/uploads/reports", express.static(uploadsReportsDir));
app.use("/api/uploads/documents", express.static(uploadsDocsDir));
app.use("/api/uploads/prescriptions", express.static(uploadsPrescriptionsDir));
app.use("/api/uploads/consultant-photos", express.static(uploadsPhotosDir));
app.use("/api/uploads/consultant-signatures", express.static(uploadsSignaturesDir));
app.use("/api/uploads/call-documents", express.static(uploadsCallDocsDir));

// Setup session-based auth
await setupAuth(app);
registerPlatformAccessRoutes(app);

// Health check endpoint (mounted before registerRoutes)
app.use("/api", healthRouter);

export default app;
