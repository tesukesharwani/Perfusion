import { File as ExpoFile } from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";
import { parse as parseExif } from "exifr";
import { Platform } from "react-native";
import type { AttachmentDraft } from "./case-file-attachments";

const MIN_IMAGE_SIZE_TO_OPTIMIZE = 512 * 1024;
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024;
const MAX_IMAGE_SIZE_TO_PREPARE = 75 * 1024 * 1024;
const JPEG_QUALITIES = [0.98, 0.96, 0.94];

function normalizeCaptureTime(value: unknown, offsetValue: unknown): string | undefined {
  if (value == null) return undefined;
  let raw = typeof value === "string" ? value.trim() : String(value).trim();
  if (!raw || raw.length > 64) return undefined;

  const exifDate = raw.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (exifDate) {
    raw = `${exifDate[1]}-${exifDate[2]}-${exifDate[3]}T${exifDate[4]}:${exifDate[5]}:${exifDate[6]}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})?$/.test(raw)) {
    return undefined;
  }

  if (/[Zz]|[+-]\d{2}:\d{2}$/.test(raw) || typeof offsetValue !== "string") return raw;
  const offset = offsetValue.trim().replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  return /^[+-]\d{2}:\d{2}$/.test(offset) ? `${raw}${offset}` : raw;
}

function getRasterFormat(draft: AttachmentDraft): "image/jpeg" | "image/png" | null {
  const extension = draft.name.toLowerCase().split(".").pop();
  if (draft.mimeType.toLowerCase() === "image/jpeg" || ["jpg", "jpeg"].includes(extension || "")) return "image/jpeg";
  if (draft.mimeType.toLowerCase() === "image/png" || extension === "png") return "image/png";
  return null;
}

async function readCaptureTime(draft: AttachmentDraft): Promise<string | undefined> {
  if (draft.capturedAt) return draft.capturedAt;
  try {
    const input = draft.webFile ?? await new ExpoFile(draft.uri).arrayBuffer();
    const metadata = await parseExif(input, {
      pick: ["DateTimeOriginal", "CreateDate", "DateTime", "OffsetTimeOriginal"],
      reviveValues: false,
    });
    return normalizeCaptureTime(
      metadata?.DateTimeOriginal ?? metadata?.CreateDate ?? metadata?.DateTime,
      metadata?.OffsetTimeOriginal,
    );
  } catch {
    return undefined;
  }
}

function encodeCanvas(canvas: HTMLCanvasElement, format: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, format, quality));
}

async function optimizeOnWeb(draft: AttachmentDraft, format: "image/jpeg" | "image/png", capturedAt?: string): Promise<AttachmentDraft> {
  const original = draft.webFile;
  if (!original || typeof createImageBitmap !== "function") return { ...draft, capturedAt };
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(original);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { alpha: format === "image/png" });
    if (!context) return { ...draft, capturedAt };
    context.drawImage(bitmap, 0, 0);
    const qualities = format === "image/jpeg" ? JPEG_QUALITIES : [undefined];
    let bestSmallerDraft: AttachmentDraft | undefined;
    for (const quality of qualities) {
      const blob = await encodeCanvas(canvas, format, quality);
      if (!blob || blob.type !== format || blob.size >= original.size) continue;
      const file = new globalThis.File([blob], draft.name, { type: format, lastModified: original.lastModified });
      const candidate = { ...draft, webFile: file, size: file.size, mimeType: format, capturedAt };
      if (file.size <= MAX_ATTACHMENT_SIZE || original.size <= MAX_ATTACHMENT_SIZE) return candidate;
      bestSmallerDraft = candidate;
    }
    return bestSmallerDraft ?? { ...draft, capturedAt };
  } catch {
    // Keep the original if this browser cannot decode or encode the image.
  } finally {
    bitmap?.close();
  }
  return { ...draft, capturedAt };
}

async function optimizeOnNative(draft: AttachmentDraft, format: "image/jpeg" | "image/png", capturedAt?: string): Promise<AttachmentDraft> {
  const originalSize = draft.size ?? new ExpoFile(draft.uri).size;
  const imageFormat = format === "image/jpeg" ? ImageManipulator.SaveFormat.JPEG : ImageManipulator.SaveFormat.PNG;
  const qualities = format === "image/jpeg" ? JPEG_QUALITIES : [1];
  let bestSmallerDraft: AttachmentDraft | undefined;
  for (const quality of qualities) {
    try {
      const result = await ImageManipulator.manipulateAsync(draft.uri, [], { compress: quality, format: imageFormat });
      const resultFile = new ExpoFile(result.uri);
      if (resultFile.size >= originalSize) continue;
      const candidate = { ...draft, uri: result.uri, size: resultFile.size, mimeType: format, capturedAt };
      if (resultFile.size <= MAX_ATTACHMENT_SIZE || originalSize <= MAX_ATTACHMENT_SIZE) return candidate;
      bestSmallerDraft = candidate;
    } catch {
      return { ...draft, capturedAt };
    }
  }
  return bestSmallerDraft ?? { ...draft, capturedAt };
}

export async function prepareBookingAttachment(draft: AttachmentDraft): Promise<AttachmentDraft> {
  const format = getRasterFormat(draft);
  if (!format) return draft;
  const originalSize = draft.size ?? (draft.webFile?.size ?? new ExpoFile(draft.uri).size);
  if (originalSize > MAX_IMAGE_SIZE_TO_PREPARE) throw new Error("Choose an image smaller than 75 MB.");
  const capturedAt = await readCaptureTime(draft);
  let prepared = { ...draft, capturedAt };
  if (originalSize >= MIN_IMAGE_SIZE_TO_OPTIMIZE) {
    prepared = Platform.OS === "web"
      ? await optimizeOnWeb(prepared, format, capturedAt)
      : await optimizeOnNative(prepared, format, capturedAt);
  }

  const finalSize = prepared.size ?? prepared.webFile?.size ?? new ExpoFile(prepared.uri).size;
  if (finalSize > MAX_ATTACHMENT_SIZE) {
    throw new Error("This image is still larger than 25 MB after optimization. Choose a smaller image.");
  }
  return { ...prepared, size: finalSize };
}
