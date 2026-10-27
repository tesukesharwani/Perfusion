import type { DiagnosticStage, LoginDiagnosticSwitch } from "./ios-login-diagnostics.types";

// Android and Web resolve this file, never the .ios implementation.
export const iosLoginDiagnosticsEnabled = false;
export function loginDiagnostic(_stage: DiagnosticStage): void {}
export function observeDiagnosticCancellation(_promise: Promise<unknown>): void {}
export function observeDiagnosticCallImport(_promise: Promise<unknown>): void {}
export function recordLoginBoundaryError(_error: unknown, _componentStack?: string): void {}
export function skipLoginDiagnosticStep(
  _key: LoginDiagnosticSwitch,
  _stage: DiagnosticStage,
): boolean { return false; }
