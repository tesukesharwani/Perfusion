import * as DocumentPicker from "expo-document-picker";
import { File as ExpoFile } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { createVideoPlayer } from "expo-video";
import { Platform } from "react-native";
import type { CaseFileAdvisorySubmissionInput } from "@workspace/api-client-react";

import { getBaseUrl, getStoredCookie } from "@/hooks/useApi";
import type { ImageUploadQualityMode } from "./image-optimization-policy";
import type { Advisory, CaseFileMessage } from "./mobile-models";
import { fetchWithTimeout, FILE_TRANSFER_TIMEOUT_MS } from "./request-timeout";
import { safeApiErrorMessage } from "./safe-api-error";

export type AttachmentSource = "camera" | "photo_gallery" | "document" | "video_camera" | "video_gallery";
export type AttachmentCategory = "lab" | "radiology" | "treatment_chart" | "general";
export type AttachmentDraft = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  width?: number;
  height?: number;
  uploadQualityMode?: ImageUploadQualityMode;
  source: AttachmentSource;
  webFile?: globalThis.File;
  durationSeconds?: number;
  capturedAt?: string;
};
export type AttachmentPickerOptions = {
  allowPreCompression?: boolean;
  includeCaptureTime?: boolean;
};

const MAX_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 75 * 1024 * 1024;
const MAX_PRECOMPRESSION_IMAGE_SIZE = 75 * 1024 * 1024;
export const isVideoDraft = (draft: Pick<AttachmentDraft, "mimeType" | "name">) =>
  /^video\/(mp4|quicktime|webm)$/i.test(draft.mimeType) || /\.(mp4|mov|webm)$/i.test(draft.name);

export async function getVideoDuration(uri: string): Promise<number> {
  if (Platform.OS === "web") {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => { const duration = video.duration; video.src = ""; resolve(duration); };
      video.onerror = () => { video.src = ""; reject(new Error("Could not read video duration.")); };
      video.src = uri;
    });
  }
  const player = createVideoPlayer({ uri });
  try {
    if (player.status === "readyToPlay") return player.duration;
    return await new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => { subscription.remove(); reject(new Error("Could not read video duration.")); }, 12000);
      const subscription = player.addListener("statusChange", ({ status }) => {
        if (status === "readyToPlay" || status === "error") {
          clearTimeout(timeout);
          subscription.remove();
          if (status === "error") reject(new Error("Could not read video duration."));
          else resolve(player.duration);
        }
      });
    });
  } finally {
    player.release();
  }
}
const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/gif",
  "application/dicom",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const ALLOWED_EXTENSIONS = new Set(["pdf", "jpg", "jpeg", "png", "gif", "dcm", "doc", "docx"]);

function validateDraft(draft: AttachmentDraft, allowPreCompression = false): AttachmentDraft {
  const extension = draft.name.toLowerCase().split(".").pop();
  const compressibleImage = /^image\/(jpeg|png|heic|heif)$/i.test(draft.mimeType) || ["jpg", "jpeg", "png", "heic", "heif"].includes(extension || "");
  const isVideo = isVideoDraft(draft);
  const maxSize = isVideo ? MAX_VIDEO_SIZE : allowPreCompression && compressibleImage ? MAX_PRECOMPRESSION_IMAGE_SIZE : MAX_SIZE;
  if (draft.size && draft.size > maxSize) {
    const message = isVideo ? "Choose a video smaller than 75 MB." : allowPreCompression && compressibleImage ? "Choose an image smaller than 75 MB." : "Choose a file smaller than 25 MB.";
    throw new Error(message);
  }
  if (isVideoDraft(draft)) return draft;
  if (!ALLOWED_MIME.has(draft.mimeType) && !ALLOWED_EXTENSIONS.has(extension || "")) {
    throw new Error("Choose a PDF, image, DICOM, DOC, or DOCX file.");
  }
  return draft;
}

async function validateSelected(draft: AttachmentDraft, options: AttachmentPickerOptions = {}): Promise<AttachmentDraft> {
  validateDraft(draft, options.allowPreCompression);
  if (isVideoDraft(draft)) {
    const duration = draft.durationSeconds ?? await getVideoDuration(draft.uri);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("Could not read video duration.");
    if (duration > 120.05) throw new Error("Video must be 2 minutes or less.");
    draft.durationSeconds = duration;
  }
  return draft;
}

export async function pickCaseFileAttachment(source: AttachmentSource, options: AttachmentPickerOptions = {}): Promise<AttachmentDraft | null> {
  if (source === "document") {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/gif",
        "application/dicom",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/octet-stream",
         "video/mp4",
         "video/quicktime",
         "video/webm",
      ],
      copyToCacheDirectory: true,
    });
    if (result.canceled) return null;
    const asset = result.assets[0];
     return validateSelected({
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType || (asset.name.toLowerCase().endsWith(".dcm") ? "application/dicom" : "application/octet-stream"),
      size: asset.size,
      webFile: asset.file,
      source,
     }, options);
  }

  if (source === "camera" || source === "video_camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error("Camera access is needed. Allow it in your device settings, or choose another source.");
  } else if (Platform.OS !== "web") {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new Error("Photo access is needed. Allow it in your device settings, or choose another source.");
  }
  const video = source === "video_camera" || source === "video_gallery";
  const result = source === "camera" || source === "video_camera"
    ? await ImagePicker.launchCameraAsync({ mediaTypes: video ? ["videos"] : ["images"], quality: options.allowPreCompression && !video ? 1 : 0.9, exif: options.includeCaptureTime && !video, videoMaxDuration: video ? 120 : undefined })
    : await ImagePicker.launchImageLibraryAsync({ mediaTypes: video ? ["videos"] : ["images"], quality: options.allowPreCompression && !video ? 1 : 0.9, exif: options.includeCaptureTime && !video });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (["image/heic", "image/heif"].includes(asset.mimeType || "") && Platform.OS !== "web") {
    const converted = await ImageManipulator.manipulateAsync(asset.uri, [], {
      compress: options.allowPreCompression ? 1 : 0.9,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return validateDraft({
      uri: converted.uri,
      name: `clinical-photo-${Date.now()}.jpg`,
      mimeType: "image/jpeg",
      size: options.allowPreCompression ? new ExpoFile(converted.uri).size : undefined,
      width: converted.width ?? asset.width,
      height: converted.height ?? asset.height,
      source,
      capturedAt: options.includeCaptureTime ? captureTimeFromExif(asset.exif) : undefined,
    }, options.allowPreCompression);
  }
  return validateSelected({
    uri: asset.uri,
    name: asset.fileName || (video ? `clinical-video-${Date.now()}.mp4` : `clinical-photo-${Date.now()}.jpg`),
    mimeType: asset.mimeType || (video ? "video/mp4" : "image/jpeg"),
    size: asset.fileSize,
    width: !video ? asset.width : undefined,
    height: !video ? asset.height : undefined,
    webFile: asset.file,
    source,
    durationSeconds: video && asset.duration ? asset.duration / 1000 : undefined,
    capturedAt: options.includeCaptureTime ? captureTimeFromExif(asset.exif) : undefined,
  }, options);
}

function captureTimeFromExif(exif?: Record<string, unknown> | null): string | undefined {
  if (!exif) return undefined;
  const value = exif.DateTimeOriginal ?? exif.CreateDate ?? exif.DateTime;
  if (value == null) return undefined;
  let raw = typeof value === "string" ? value.trim() : String(value).trim();
  const match = raw.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (match) raw = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})?$/.test(raw)) return undefined;
  const offset = exif.OffsetTimeOriginal;
  if (/[Zz]|[+-]\d{2}:\d{2}$/.test(raw) || typeof offset !== "string") return raw;
  const normalizedOffset = offset.trim().replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  return /^[+-]\d{2}:\d{2}$/.test(normalizedOffset) ? `${raw}${normalizedOffset}` : raw;
}

export class CaseFileAttachmentUploadError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "CaseFileAttachmentUploadError";
    this.status = status;
  }
}

export function uploadCaseFileAttachment(
  bookingId: string,
  draft: AttachmentDraft,
  category: AttachmentCategory | "uncategorized",
  returnMessage: true,
): Promise<CaseFileMessage>;
export function uploadCaseFileAttachment(
  bookingId: string,
  draft: AttachmentDraft,
  category: AttachmentCategory | "uncategorized",
  returnMessage?: false,
): Promise<void>;
export async function uploadCaseFileAttachment(
  bookingId: string,
  draft: AttachmentDraft,
  category: AttachmentCategory | "uncategorized",
  returnMessage = false,
): Promise<CaseFileMessage | void> {
  const form = new FormData();
  const file = Platform.OS === "web" && draft.webFile ? draft.webFile : new ExpoFile(draft.uri);
  form.append("file", file, draft.name);
  form.append("source", draft.source);
  form.append("category", category);
  if (draft.capturedAt) form.append("capturedAt", draft.capturedAt);
  const cookie = await getStoredCookie();
  const response = await fetchWithTimeout(
    `${getBaseUrl()}/api/bookings/${encodeURIComponent(bookingId)}/case-file/attachments`,
    {
      method: "POST",
      credentials: "include",
      headers: { "X-Mobile-Client": "1", ...(cookie ? { Cookie: cookie } : {}) },
      body: form,
    },
    FILE_TRANSFER_TIMEOUT_MS,
    expoFetch as unknown as typeof fetch,
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = body && typeof body === "object"
      ? (body as { message?: unknown; error?: unknown }).message ?? (body as { error?: unknown }).error
      : null;
    const fallback = response.status === 413
      ? "This file is too large. Choose a smaller file and try again."
      : "The document could not be attached. Please try again.";
    throw new CaseFileAttachmentUploadError(safeApiErrorMessage(message, fallback), response.status);
  }
  // Existing callers retain their response-free behavior. Chat needs the confirmed IDs.
  if (returnMessage) return response.json();
}

type MobileCaseFileAdvisoryInput = Omit<CaseFileAdvisorySubmissionInput, "file"> & {
  file?: AttachmentDraft;
};

export async function submitCaseFileAdvisory(
  bookingId: string,
  input: MobileCaseFileAdvisoryInput,
): Promise<Advisory> {
  const form = new FormData();
  const narrative = input.narrative?.trim();
  if (narrative) form.append("narrative", narrative);
  if (input.file) {
    if (isVideoDraft(input.file)) throw new Error("Clinical Advisories accept documents and images, not videos.");
    validateDraft(input.file);
    const file = Platform.OS === "web" && input.file.webFile
      ? input.file.webFile
      : new ExpoFile(input.file.uri);
    form.append("file", file, input.file.name);
  }

  const cookie = await getStoredCookie();
  const response = await fetchWithTimeout(
    `${getBaseUrl()}/api/bookings/${encodeURIComponent(bookingId)}/case-file/advisories/submit`,
    {
      method: "POST",
      credentials: "include",
      headers: { "X-Mobile-Client": "1", ...(cookie ? { Cookie: cookie } : {}) },
      body: form,
    },
    FILE_TRANSFER_TIMEOUT_MS,
    expoFetch as unknown as typeof fetch,
  );
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || body.error || `Could not publish Clinical Advisory (${response.status}).`);
  }
  return response.json() as Promise<Advisory>;
}