import { Platform } from "react-native";
import settings from "../ios-login-diagnostics.json";
import build from "./ios-login-build.json";
import { diagnosticStages, type DiagnosticStage } from "./ios-login-diagnostics.types";
import type { File } from "expo-file-system";

export const iosLoginDiagnosticsEnabled =
  Platform.OS === "ios" && !__DEV__ && settings.enabled === true;
const MAX_RECORDS = 160;
const MAX_BYTES = 96 * 1024;
let active = false;
let sequence = 0;
let startedAt = 0;
let bytesWritten = 0;
let seen: Partial<Record<DiagnosticStage, boolean>> = {};
let logFile: File | null = null;

function captureFile(): File {
  // No native storage/sharing imports or calls until an enabled iOS diagnostic action.
  const { Directory, File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
  const directory = new Directory(Paths.document, "perfusion-ios-login-diagnostics");
  directory.create({ idempotent: true, intermediates: true });
  return new File(directory, "perfusion-ios-login.jsonl");
}

function append(line: string): void {
  if (!logFile || bytesWritten + line.length > MAX_BYTES) return;
  // All records are ASCII and bounded. Append and close synchronously: no timers,
  // telemetry, promises, or awaiting I/O in the observed auth/cache operations.
  const buffer = new Uint8Array(line.length);
  for (let i = 0; i < line.length; i += 1) buffer[i] = line.charCodeAt(i);
  const handle = logFile.open();
  try {
    handle.offset = handle.size;
    handle.writeBytes(buffer);
    bytesWritten += buffer.length;
  } finally {
    handle.close();
  }
}

export function loginDiagnostic(stage: DiagnosticStage): void {
  try {
    if (!iosLoginDiagnosticsEnabled || !active || sequence >= MAX_RECORDS ||
        diagnosticStages.indexOf(stage) < 0) return;
    // Startup can clear an expired session before manual login. Permit the
    // actual login's boundaries to be recorded again, without losing startup
    // evidence or resetting the total record/size bounds.
    if (stage === "login.request" || stage === "google.exchange.response") seen = {};
    if (seen[stage]) return;
    seen[stage] = true; // Once per stage/attempt, including polling and renders.
    sequence += 1;
    const line = JSON.stringify({ seq: sequence, ms: Date.now() - startedAt, stage }) + "\n";
    // A failed file write must never prevent the original login operation.
    try { append(line); } catch {}
    try { console.info("[perfusion-ios-login] " + line.trim()); } catch {}
  } catch {
    // Diagnostics must not throw into app code.
  }
}

/** Observe module settlement only in the explicitly enabled iOS Release capture. */
export function observeDiagnosticCallImport(promise: Promise<unknown>): void {
  if (!iosLoginDiagnosticsEnabled) return;
  try {
    // Observe only: never substitute or await this promise in the calling flow.
    void promise.then(
      () => { loginDiagnostic("calls.import.fulfilled"); },
      () => { loginDiagnostic("calls.import.rejected"); },
    );
  } catch {
    // Diagnostics must never abort module loading.
  }
}

/** Called only by the diagnostic gate, before mounting any auth providers. */
export function startLoginDiagnosticCapture(): void {
  try {
    if (!iosLoginDiagnosticsEnabled) return;
    active = false;
    logFile = captureFile();
    // Explicit Start new capture action authorizes replacing the last log.
    logFile.write("");
    sequence = 0;
    bytesWritten = 0;
    seen = {};
    startedAt = Date.now();
    const Constants = (require("expo-constants") as typeof import("expo-constants")).default;
    const nativeBuild = Constants.platform?.ios?.buildNumber ?? "unknown";
    // Only safe build identifiers, never the whole config/manifest/environment.
    const safe = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9._-]{1,80}$/.test(value)
      ? value : "unknown";
    append(JSON.stringify({
      formatVersion: settings.formatVersion,
      sourceDigest: safe(build.sourceDigest),
      captureBuild: safe(build.captureBuild),
      nativeBuild: safe(nativeBuild),
      startedAt: new Date(startedAt).toISOString(),
    }) + "\n");
    active = true;
    loginDiagnostic("capture.started");
  } catch {
    active = false;
    logFile = null;
  }
}

export function savedLoginDiagnosticStatus(): "saved" | "empty" | "unavailable" {
  try {
    if (!iosLoginDiagnosticsEnabled) return "unavailable";
    const file = captureFile();
    return file.exists && file.size > 0 ? "saved" : "empty";
  } catch { return "unavailable"; }
}

export async function shareLoginDiagnosticCapture(): Promise<boolean> {
  try {
    if (!iosLoginDiagnosticsEnabled || savedLoginDiagnosticStatus() !== "saved") return false;
    const sharing = require("expo-sharing") as typeof import("expo-sharing");
    if (!(await sharing.isAvailableAsync())) return false;
    await sharing.shareAsync(captureFile().uri, {
      mimeType: "text/plain", UTI: "public.plain-text",
      dialogTitle: "Share iOS login diagnostic log",
    });
    return true;
  } catch { return false; }
}

export function observeDiagnosticCancellation(promise: Promise<unknown>): void {
  try {
    if (!iosLoginDiagnosticsEnabled || !active) return;
    // Observe settlement only in the diagnostic variant; never await cancellation
    // or delay clear(). No error details or extra propagation.
    void promise.then(
      () => loginDiagnostic("cache.cancel.settled"),
      () => loginDiagnostic("cache.cancel.rejected"),
    );
  } catch {}
}
