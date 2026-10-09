const mediaTypes: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", bmp: "image/bmp",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg",
  pdf: "application/pdf",
};

// Resolve display metadata only; never modify the stored reference or record.
export function caseFileAttachmentMetadata(row: {
  original_filename?: string | null;
  mime_type?: string | null;
  legacy_url?: string | null;
  object_path?: string | null;
}) {
  let filename = row.original_filename || "";
  if (!filename) {
    const target = row.object_path || row.legacy_url || "";
    try {
      const pathname = /^https?:\/\//i.test(target) ? new URL(target).pathname : target;
      filename = decodeURIComponent(pathname.split("/").pop() || "");
    } catch {
      filename = "";
    }
  }
  filename = filename.replace(/["\r\n\\/]/g, "_") || "attachment";
  const extension = filename.split(".").pop()?.toLowerCase() || "";
  const inferredType = mediaTypes[extension] || "application/octet-stream";
  return {
    originalFilename: filename,
    mimeType: row.mime_type && row.mime_type !== "application/octet-stream" ? row.mime_type : inferredType,
  };
}
