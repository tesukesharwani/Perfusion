import { createHash } from "node:crypto";
import type { Express } from "express";
import { storage } from "../storage";

type AssetKind = "photo" | "signature";

function isInlineImage(value: string | null | undefined): value is string {
  return typeof value === "string" && /^data:image\/[a-z\d.+-]+(?:;[^,]*)?,/i.test(value);
}

function assetVersion(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

/** Only substitute embedded images; existing hosted URLs/nulls stay unchanged. */
export function mobileConsultantAssetReference(
  consultantId: string,
  kind: AssetKind,
  source: string | null | undefined,
): string | null | undefined {
  if (!isInlineImage(source)) return source;
  return `/api/consultants/${encodeURIComponent(consultantId)}/list-assets/${kind}?v=${assetVersion(source)}`;
}

export function registerConsultantListAssetRoutes(app: Express): void {
  app.get("/api/consultants/:id/list-assets/:kind", async (req, res): Promise<void> => {
    // These bytes were already public in the list. Do not expose assets from
    // pending, rejected or inactive profiles just because their ID is known.
    res.set("Cache-Control", "no-store");
    const kind = req.params.kind;
    if (kind !== "photo" && kind !== "signature") {
      res.status(404).json({ message: "Consultant image not found" });
      return;
    }
    try {
      const consultant = await storage.getConsultantById(req.params.id);
      if (!consultant || consultant.status !== "active" || consultant.approvalStatus !== "approved") {
        res.status(404).json({ message: "Consultant image not found" });
        return;
      }

      let source = kind === "signature" ? consultant.digitalSignatureUrl : consultant.photoUrl;
      if (kind === "photo") {
        // Match the list's historical account-photo fallback exactly.
        if (source?.startsWith("/api/uploads/") || source?.startsWith("/uploads/")) source = null;
        if (!source && consultant.providerId) {
          const provider = await storage.getProviderById(consultant.providerId);
          if (provider?.type === "consultant") {
            const user = await storage.getUserById(provider.userId);
            const photo = user?.profileImageUrl;
            source = photo && !photo.startsWith("/api/uploads/") && !photo.startsWith("/uploads/")
              ? photo
              : null;
          }
        }
      }
      if (!isInlineImage(source)) {
        res.status(404).json({ message: "Consultant image not found" });
        return;
      }

      const comma = source.indexOf(",");
      const metadata = source.slice(5, comma).split(";");
      const bytes = metadata.some(part => part.toLowerCase() === "base64")
        ? Buffer.from(source.slice(comma + 1), "base64")
        : Buffer.from(decodeURIComponent(source.slice(comma + 1)), "utf8");
      if (!bytes.length) {
        res.status(404).json({ message: "Consultant image not found" });
        return;
      }

      // Read current bytes on every request. Updated content changes both the
      // list URL (native cache key) and ETag; never pin an old image permanently.
      res.set({
        "Content-Type": metadata[0],
        "Cache-Control": "private, no-cache, max-age=0, must-revalidate",
        "ETag": `"${assetVersion(source)}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      res.send(bytes);
    } catch (error) {
      req.log.error({ err: error, consultantId: req.params.id, kind }, "Could not load consultant list image");
      res.status(500).json({ message: "Consultant image could not be loaded" });
    }
  });
}
