import type { DiagnosticStage } from "./ios-login-diagnostics.types";

// Android and Web resolve this file, never the .ios implementation.
export const iosLoginDiagnosticsEnabled = false;
export function loginDiagnostic(_stage: DiagnosticStage): void {}
export function observeDiagnosticCancellation(_promise: Promise<unknown>): void {}
export function observeDiagnosticCallImport(_promise: Promise<unknown>): void {}
