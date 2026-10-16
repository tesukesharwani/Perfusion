import { parse as parseExif } from "exifr";

const MIN_IMAGE_SIZE_TO_OPTIMIZE = 512 * 1024;
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024;
const MAX_IMAGE_SIZE_TO_PREPARE = 75 * 1024 * 1024;
const JPEG_QUALITIES = [0.98, 0.96, 0.94];

type PreparedBookingImage = {
  file: File;
  capturedAt?: string;
};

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

async function readCaptureTime(file: File): Promise<string | undefined> {
  try {
    const metadata = await parseExif(file, {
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

function rasterFormat(file: File): "image/jpeg" | "image/png" | null {
  const type = file.type.toLowerCase();
  const extension = file.name.toLowerCase().split(".").pop();
  if (type === "image/jpeg" || extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (type === "image/png" || extension === "png") return "image/png";
  return null;
}

function encodeCanvas(canvas: HTMLCanvasElement, format: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, format, quality));
}

export async function prepareBookingImage(file: File): Promise<PreparedBookingImage> {
  const format = rasterFormat(file);
  if (!format) return { file };
  if (file.size > MAX_IMAGE_SIZE_TO_PREPARE) {
    throw new Error("Choose an image smaller than 75 MB.");
  }
  const capturedAt = await readCaptureTime(file);
  if (file.size < MIN_IMAGE_SIZE_TO_OPTIMIZE) return { file, capturedAt };
  if (typeof createImageBitmap !== "function") {
    if (file.size > MAX_ATTACHMENT_SIZE) throw new Error("This browser cannot optimize the selected image. Choose an image smaller than 25 MB.");
    return { file, capturedAt };
  }

  let bitmap: ImageBitmap | undefined;
  let bestSmallerFile: File | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { alpha: format === "image/png" });
    if (!context) return { file, capturedAt };
    context.drawImage(bitmap, 0, 0);

    const qualities = format === "image/jpeg" ? JPEG_QUALITIES : [undefined];
    for (const quality of qualities) {
      const blob = await encodeCanvas(canvas, format, quality);
      if (!blob || blob.type !== format || blob.size >= file.size) continue;
      const optimizedFile = new File([blob], file.name, { type: format, lastModified: file.lastModified });
      if (optimizedFile.size <= MAX_ATTACHMENT_SIZE || file.size <= MAX_ATTACHMENT_SIZE) {
        return { file: optimizedFile, capturedAt };
      }
      bestSmallerFile = optimizedFile;
    }
  } catch {
    // Keep the original when this browser cannot safely decode or encode it.
  } finally {
    bitmap?.close();
  }
  if (file.size > MAX_ATTACHMENT_SIZE && (!bestSmallerFile || bestSmallerFile.size > MAX_ATTACHMENT_SIZE)) {
    throw new Error("This image is still larger than 25 MB after optimization. Choose a smaller image.");
  }
  return { file: bestSmallerFile ?? file, capturedAt };
}
