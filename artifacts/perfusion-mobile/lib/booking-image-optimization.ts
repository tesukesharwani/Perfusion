import { File as ExpoFile } from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";
import { parse as parseExif } from "exifr";
import { Image, Platform } from "react-native";
import type { AttachmentDraft } from "./case-file-attachments";
import {
  computeResizeDimensions,
  FAST_UPLOAD_JPEG_QUALITIES,
  FAST_UPLOAD_MAX_DIMENSION,
  ORIGINAL_JPEG_QUALITIES,
  type ImageUploadQualityMode,
} from "./image-optimization-policy";

const MIN_IMAGE_SIZE_TO_OPTIMIZE = 512 * 1024;
const MIN_FAST_UPLOAD_SIZE_TO_OPTIMIZE = 256 * 1024;
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024;
const MAX_IMAGE_SIZE_TO_PREPARE = 75 * 1024 * 1024;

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

async function readNativeImageDimensions(
  draft: AttachmentDraft,
): Promise<{ width: number; height: number } | null> {
  if (typeof draft.width === "number" && typeof draft.height === "number" && draft.width > 0 && draft.height > 0) {
    return { width: draft.width, height: draft.height };
  }
  return new Promise((resolve) => {
    Image.getSize(
      draft.uri,
      (width, height) => resolve({ width, height }),
      () => resolve(null),
    );
  });
}

function encodeCanvas(canvas: HTMLCanvasElement, format: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, format, quality));
}

async function optimizeOnWeb(
  draft: AttachmentDraft,
  format: "image/jpeg" | "image/png",
  mode: ImageUploadQualityMode,
  capturedAt?: string,
): Promise<AttachmentDraft> {
  const original = draft.webFile;
  if (!original || typeof createImageBitmap !== "function") {
    return { ...draft, capturedAt, uploadQualityMode: mode };
  }
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(original);
    const resized =
      mode === "fast"
        ? computeResizeDimensions(bitmap.width, bitmap.height, FAST_UPLOAD_MAX_DIMENSION)
        : null;
    const canvas = document.createElement("canvas");
    canvas.width = resized ? resized.width : bitmap.width;
    canvas.height = resized ? resized.height : bitmap.height;
    const context = canvas.getContext("2d", { alpha: format === "image/png" && mode !== "fast" });
    if (!context) return { ...draft, capturedAt, uploadQualityMode: mode };
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const outputFormat = mode === "fast" ? "image/jpeg" : format;
    const qualities: ReadonlyArray<number | undefined> =
      mode === "fast"
        ? FAST_UPLOAD_JPEG_QUALITIES
        : format === "image/jpeg"
          ? ORIGINAL_JPEG_QUALITIES
          : [undefined];
    let bestSmallerDraft: AttachmentDraft | undefined;
    for (const quality of qualities) {
      const blob = await encodeCanvas(canvas, outputFormat, quality);
      if (!blob || blob.type !== outputFormat || blob.size >= original.size) continue;
      const outName =
        outputFormat === "image/jpeg" && /\.png$/i.test(draft.name)
          ? draft.name.replace(/\.png$/i, ".jpg")
          : draft.name;
      const file = new globalThis.File([blob], outName, {
        type: outputFormat,
        lastModified: original.lastModified,
      });
      const candidate: AttachmentDraft = {
        ...draft,
        name: outName,
        webFile: file,
        size: file.size,
        width: canvas.width,
        height: canvas.height,
        mimeType: outputFormat,
        capturedAt,
        uploadQualityMode: mode,
      };
      if (file.size <= MAX_ATTACHMENT_SIZE || original.size <= MAX_ATTACHMENT_SIZE) return candidate;
      bestSmallerDraft = candidate;
    }
    return bestSmallerDraft ?? { ...draft, capturedAt, uploadQualityMode: mode };
  } catch {
    // Keep the original if this browser cannot decode or encode the image.
  } finally {
    bitmap?.close();
  }
  return { ...draft, capturedAt, uploadQualityMode: mode };
}

async function optimizeOnNative(
  draft: AttachmentDraft,
  format: "image/jpeg" | "image/png",
  mode: ImageUploadQualityMode,
  capturedAt?: string,
): Promise<AttachmentDraft> {
  const originalSize = draft.size ?? new ExpoFile(draft.uri).size;
  const outputFormat = mode === "fast" ? "image/jpeg" : format;
  const imageFormat =
    outputFormat === "image/jpeg"
      ? ImageManipulator.SaveFormat.JPEG
      : ImageManipulator.SaveFormat.PNG;
  const qualities =
    mode === "fast"
      ? FAST_UPLOAD_JPEG_QUALITIES
      : format === "image/jpeg"
        ? ORIGINAL_JPEG_QUALITIES
        : [1];

  const actions: ImageManipulator.Action[] = [];
  if (mode === "fast") {
    const dims = await readNativeImageDimensions(draft);
    const resized = dims
      ? computeResizeDimensions(dims.width, dims.height, FAST_UPLOAD_MAX_DIMENSION)
      : null;
    if (resized) {
      actions.push({ resize: { width: resized.width, height: resized.height } });
    }
  }

  let bestSmallerDraft: AttachmentDraft | undefined;
  for (const quality of qualities) {
    try {
      const result = await ImageManipulator.manipulateAsync(draft.uri, actions, {
        compress: quality,
        format: imageFormat,
      });
      const resultFile = new ExpoFile(result.uri);
      if (resultFile.size >= originalSize) continue;
      const outName =
        outputFormat === "image/jpeg" && /\.png$/i.test(draft.name)
          ? draft.name.replace(/\.png$/i, ".jpg")
          : draft.name;
      const candidate: AttachmentDraft = {
        ...draft,
        name: outName,
        uri: result.uri,
        size: resultFile.size,
        width: result.width,
        height: result.height,
        mimeType: outputFormat,
        capturedAt,
        uploadQualityMode: mode,
      };
      if (resultFile.size <= MAX_ATTACHMENT_SIZE || originalSize <= MAX_ATTACHMENT_SIZE) return candidate;
      bestSmallerDraft = candidate;
    } catch {
      return { ...draft, capturedAt, uploadQualityMode: mode };
    }
  }
  return bestSmallerDraft ?? { ...draft, capturedAt, uploadQualityMode: mode };
}

export async function prepareBookingAttachment(
  draft: AttachmentDraft,
  options: { mode?: ImageUploadQualityMode } = {},
): Promise<AttachmentDraft> {
  const mode: ImageUploadQualityMode = options.mode ?? "original";
  const format = getRasterFormat(draft);
  if (!format) return draft;
  const originalSize = draft.size ?? (draft.webFile?.size ?? new ExpoFile(draft.uri).size);
  if (originalSize > MAX_IMAGE_SIZE_TO_PREPARE) throw new Error("Choose an image smaller than 75 MB.");
  const capturedAt = await readCaptureTime(draft);
  let prepared: AttachmentDraft = { ...draft, capturedAt, uploadQualityMode: mode };
  const minThreshold = mode === "fast" ? MIN_FAST_UPLOAD_SIZE_TO_OPTIMIZE : MIN_IMAGE_SIZE_TO_OPTIMIZE;
  if (originalSize >= minThreshold) {
    prepared = Platform.OS === "web"
      ? await optimizeOnWeb(prepared, format, mode, capturedAt)
      : await optimizeOnNative(prepared, format, mode, capturedAt);
  }

  const finalSize = prepared.size ?? prepared.webFile?.size ?? new ExpoFile(prepared.uri).size;
  if (finalSize > MAX_ATTACHMENT_SIZE) {
    throw new Error("This image is still larger than 25 MB after optimization. Choose a smaller image.");
  }
  return { ...prepared, size: finalSize };
}
