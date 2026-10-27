import { Platform } from "react-native";
import settings from "../ios-login-diagnostics.json";
import build from "./ios-login-build.json";
import {
  diagnosticStages, defaultLoginDiagnosticSwitches, type DiagnosticStage,
  type LoginDiagnosticSwitch, type LoginDiagnosticSwitches,
} from "./ios-login-diagnostics.types";
import type { File } from "expo-file-system";
import { navigationDiagnosticCategory, type NavigationDiagnosticContext } from "./ios-login-diagnostics.types";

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
let switches: LoginDiagnosticSwitches = { ...defaultLoginDiagnosticSwitches };
let recordingError = false;
let fatalRecovery: (() => void) | null = null;
let lifecycleRecords = 0;
const lifecycleMounts = { dashboard: 0, tabs: 0 };
let navigationRecords = 0;
let navigationContext: NavigationDiagnosticContext | null = null;
let previousNavigationSnapshot = "";
let lastTabsRouteKey: string | undefined;
let tabsRouteInstance = 0;

function appendNavigation(stage: "nav.root.snapshot" | "nav.request", source: "root" | "login" | "other", destination: unknown): void {
  try {
    if (!iosLoginDiagnosticsEnabled || !active || navigationRecords >= 40 || sequence >= MAX_RECORDS) return;
    const categories = ["login", "tabs", "verification", "profile", "agreement", "callback-device", "other"];
    const reasons = ["unauthenticated", "verification", "profile", "agreement", "callback-device", "authenticated-tabs", "other", "none"];
    navigationRecords += 1;
    append(asciiJSON({
      seq: ++sequence, ms: Date.now() - startedAt, stage,
      navigationSeq: navigationRecords, navigationCapReached: navigationRecords === 40,
      source, destination: navigationDiagnosticCategory(destination),
      contextKnown: navigationContext !== null,
      currentRoute: categories.includes(navigationContext?.currentRoute ?? "") ? navigationContext!.currentRoute : "other",
      gateReason: reasons.includes(navigationContext?.gateReason ?? "") ? navigationContext!.gateReason : "none",
      showingWelcome: navigationContext?.showingWelcome === true,
      accountIdentityChanged: navigationContext?.accountIdentityChanged === true,
      tabsRouteInstance, tabsRoutePresent: lastTabsRouteKey !== undefined,
    }));
  } catch { /* Recorder failures must not affect navigation. */ }
}

/** A render-time gate snapshot, NOT a navigation request. Keys stay in memory only. */
export function recordRootNavigation(context: NavigationDiagnosticContext, tabsRouteKey?: string): void {
  try {
    if (!iosLoginDiagnosticsEnabled || !active) return;
    navigationContext = context;
    if (tabsRouteKey !== lastTabsRouteKey) {
      if (tabsRouteKey !== undefined) tabsRouteInstance += 1;
      lastTabsRouteKey = tabsRouteKey;
    }
    const snapshot = JSON.stringify([context, tabsRouteInstance, lastTabsRouteKey !== undefined]);
    if (snapshot === previousNavigationSnapshot) return;
    previousNavigationSnapshot = snapshot;
    const destinations = { login: "/login", tabs: "/(tabs)", verification: "/verify-email", profile: "/complete-profile", agreement: "/agreement", "callback-device": "/callback-device", other: "" };
    appendNavigation("nav.root.snapshot", "root", destinations[context.destination]);
  } catch { /* Never publish React state from diagnostics. */ }
}

/** Record immediately before the existing replacement call; do not intercept it. */
export function recordNavigationRequest(source: "login" | "root" | "other", href: unknown): void {
  appendNavigation("nav.request", source, href);
}

/** Repeating lifecycle evidence has its own shared cap and never changes app state. */
export function recordLoginLifecycle(
  stage: "dashboard.mount" | "dashboard.unmount" | "dashboard.reminders" | "tabs.mount" | "tabs.unmount",
  instance = 0,
  visible?: boolean,
): number {
  try {
    if (!iosLoginDiagnosticsEnabled || !active) return 0;
    if (stage === "dashboard.mount") instance = ++lifecycleMounts.dashboard;
    if (stage === "tabs.mount") instance = ++lifecycleMounts.tabs;
    if (lifecycleRecords >= 40 || sequence >= MAX_RECORDS) return instance;
    lifecycleRecords += 1;
    append(asciiJSON({
      seq: ++sequence, ms: Date.now() - startedAt, stage, instance,
      ...(stage === "dashboard.reminders" ? { visible: visible === true } : {}),
    }));
    return instance;
  } catch {
    // A failed diagnostic write must never interrupt mount, cleanup or dismissal.
    return instance;
  }
}

function diagnosticDirectory() {
  const { Directory, Paths } = require("expo-file-system") as typeof import("expo-file-system");
  const directory = new Directory(Paths.document, "perfusion-ios-login-diagnostics");
  directory.create({ idempotent: true, intermediates: true });
  return directory;
}

function switchFile(): File {
  const { File } = require("expo-file-system") as typeof import("expo-file-system");
  return new File(diagnosticDirectory(), "ios-login-switches.json");
}

export function getLoginDiagnosticSwitches(): LoginDiagnosticSwitches {
  return { ...switches };
}

export function setLoginDiagnosticSwitch(
  key: LoginDiagnosticSwitch, value: boolean,
): LoginDiagnosticSwitches {
  try {
    if (!iosLoginDiagnosticsEnabled) return getLoginDiagnosticSwitches();
    const next = { ...switches, [key]: value };
    // Same private local filesystem as the log; no Keychain or push APIs.
    switchFile().write(JSON.stringify(next));
    switches = next;
  } catch {
    // Do not apply a switch that could not be saved.
  }
  return getLoginDiagnosticSwitches();
}

export function skipLoginDiagnosticStep(
  key: LoginDiagnosticSwitch, stage: DiagnosticStage,
): boolean {
  if (!iosLoginDiagnosticsEnabled || !switches[key]) return false;
  loginDiagnostic(stage);
  return true;
}

export function onDiagnosticFatalError(listener: () => void): () => void {
  if (!iosLoginDiagnosticsEnabled) return () => {};
  fatalRecovery = listener;
  return () => { if (fatalRecovery === listener) fatalRecovery = null; };
}

function captureFile(): File {
  // No native storage/sharing imports or calls until an enabled iOS diagnostic action.
  const { File } = require("expo-file-system") as typeof import("expo-file-system");
  return new File(diagnosticDirectory(), "perfusion-ios-login.jsonl");
}

/** Redact before truncating, including the first line of an Error stack. */
function sanitizedText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value.slice(0, 8192)
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi, "[credential]")
    .replace(/\b(?:(?:access|refresh|id)[_-]?token|token|password|secret|cookie|authorization|api[_-]?key)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, "[credential]")
    .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[token]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/(?:https?|wss?):\/\/[^\s)]+/gi, "[url]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[id]")
    .replace(/(?:\+?\d[\d ().-]{5,}\d)/g, "[number]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[long-id]")
    .slice(0, limit);
}

function sanitizedStackLine(line: string): string {
  // Keep source line/column offsets useful for mapping. Only preserve trailing
  // numeric coordinates of a recognizable frame, never numbers in its message.
  if (!/^\s*at\b|^[^@\s]+@/.test(line)) return sanitizedText(line, 300);
  const location = line.match(/([:@]\d+(?::\d+)?\)?)$/)?.[0];
  if (!location) return sanitizedText(line, 300);
  const body = line.slice(0, -location.length);
  return sanitizedText(body, 260) + location.slice(0, 40);
}

function asciiJSON(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (character) =>
    "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0")) + "\n";
}

function captureHeader(): void {
  const Constants = (require("expo-constants") as typeof import("expo-constants")).default;
  const nativeBuild = Constants.platform?.ios?.buildNumber ?? "unknown";
  const safe = (value: unknown) =>
    typeof value === "string" && /^[a-zA-Z0-9._-]{1,80}$/.test(value) ? value : "unknown";
  append(asciiJSON({
    formatVersion: settings.formatVersion,
    sourceDigest: safe(build.sourceDigest),
    captureBuild: safe(build.captureBuild),
    nativeBuild: safe(nativeBuild),
    startedAt: new Date(startedAt).toISOString(),
    switches: getLoginDiagnosticSwitches(),
  }));
}

/** Append a new session without destroying a previously saved reproduction. */
function resumeErrorCapture(): void {
  if (active) return;
  logFile = captureFile();
  if (!logFile.exists) logFile.write("");
  bytesWritten = logFile.size;
  sequence = 0;
  seen = {};
  startedAt = Date.now();
  captureHeader();
  active = true;
}

function recordJavaScriptError(
  stage: "js.error" | "js.rejection" | "boundary.error",
  error: unknown, isFatal: boolean, componentStack?: string,
): void {
  if (!iosLoginDiagnosticsEnabled || recordingError) return;
  recordingError = true;
  try {
    resumeErrorCapture();
    // Leave room beyond ordinary progress markers for the original exception.
    if (sequence >= MAX_RECORDS + 16) return;
    const details = error != null && (typeof error === "object" || typeof error === "function")
      ? error as { name?: unknown; message?: unknown; stack?: unknown } : null;
    const message = details ? details.message : error;
    const stack = details?.stack;
    const record = {
      seq: ++sequence, ms: Date.now() - startedAt, stage, isFatal,
      name: sanitizedText(details?.name, 80),
      message: sanitizedText(message, 200),
      stack: typeof stack === "string"
        ? stack.slice(0, 16384).split(/\r?\n/).slice(0, 8).map(sanitizedStackLine)
        : [],
      ...(stage === "boundary.error" ? {
        componentStack: typeof componentStack === "string"
          ? componentStack.slice(0, 16384).split(/\r?\n/).slice(0, 8).map(sanitizedStackLine)
          : [],
      } : {}),
    };
    // Never console-log error contents or pass raw error objects to storage.
    append(asciiJSON(record));
  } catch {
    // Includes throwing getters and unavailable storage. Never recurse into ErrorUtils.
  } finally {
    recordingError = false;
  }
}

export function recordLoginBoundaryError(error: unknown, componentStack?: string): void {
  recordJavaScriptError("boundary.error", error, false, componentStack);
}

type GlobalErrorHandler = (error: unknown, isFatal?: boolean) => void;

function installJavaScriptErrorCapture(): void {
  if (!iosLoginDiagnosticsEnabled) return;
  try {
    const file = switchFile();
    if (file.exists) {
      const saved: unknown = JSON.parse(file.textSync());
      if (saved && typeof saved === "object") {
        for (const key of Object.keys(defaultLoginDiagnosticSwitches) as LoginDiagnosticSwitch[]) {
          switches[key] = (saved as Record<string, unknown>)[key] === true;
        }
      }
    }
  } catch {
    switches = { ...defaultLoginDiagnosticSwitches };
  }
  try {
    const runtime = globalThis as typeof globalThis & {
      ErrorUtils?: {
        getGlobalHandler: () => GlobalErrorHandler;
        setGlobalHandler: (handler: GlobalErrorHandler) => void;
      };
      HermesInternal?: {
        enablePromiseRejectionTracker?: (options: {
          allRejections: boolean;
          onUnhandled: (id: number, error: unknown) => void;
          onHandled: (id: number) => void;
        }) => void;
      };
    };
    const original = runtime.ErrorUtils?.getGlobalHandler();
    if (original && runtime.ErrorUtils) {
      runtime.ErrorUtils.setGlobalHandler((error, isFatal) => {
        recordJavaScriptError("js.error", error, isFatal === true);
        if (isFatal === true && switches.keepAliveOnFatal) {
          // Best-effort recovery of the existing screen, not a repaired app state.
          try { setTimeout(() => { try { fatalRecovery?.(); } catch {} }, 0); } catch {}
          return;
        }
        original(error, isFatal);
      });
    }
    // RN enables Hermes tracking only in __DEV__. Enable the existing engine
    // hook in this Release diagnostic variant, without changing Promise itself.
    runtime.HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, error) => { recordJavaScriptError("js.rejection", error, false); },
      onHandled: () => {},
    });
  } catch {
    // An unavailable runtime hook must not prevent login or replace its behavior.
  }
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
    lifecycleRecords = 0;
    navigationRecords = 0;
    navigationContext = null;
    previousNavigationSnapshot = "";
    lastTabsRouteKey = undefined;
    tabsRouteInstance = 0;
    startedAt = Date.now();
    captureHeader();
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

// Runs when this existing diagnostic module is imported, before login effects.
installJavaScriptErrorCapture();
