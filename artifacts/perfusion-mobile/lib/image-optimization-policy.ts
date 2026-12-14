export type ImageUploadQualityMode = "original" | "fast";

export const ORIGINAL_JPEG_QUALITIES = [0.98, 0.96, 0.94] as const;
export const FAST_UPLOAD_JPEG_QUALITIES = [0.84, 0.8] as const;
export const FAST_UPLOAD_MAX_DIMENSION = 2048;

/**
 * Computes proportional target dimensions when the longest edge exceeds maxDimension.
 * Returns null if the image is already within bounds or dimensions are invalid (never upscales).
 */
export function computeResizeDimensions(
  width: number,
  height: number,
  maxDimension: number = FAST_UPLOAD_MAX_DIMENSION,
): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return null;
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function formatAttachmentSize(bytes?: number): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
