import type { DiagnosticStage, LoginDiagnosticSwitch } from "./ios-login-diagnostics.types";
import type { NavigationDiagnosticContext } from "./ios-login-diagnostics.types";

// Android and Web resolve this file, never the .ios implementation.
export const iosLoginDiagnosticsEnabled = false;
export function recordRootNavigation(_context: NavigationDiagnosticContext, _tabsRouteKey?: string): void {}
export function recordNavigationRequest(_source: "login" | "root" | "other", _href: unknown): void {}
export function loginDiagnostic(_stage: DiagnosticStage): void {}
export function recordLoginLifecycle(
  _stage: "dashboard.mount" | "dashboard.unmount" | "dashboard.reminders" | "tabs.mount" | "tabs.unmount",
  _instance = 0,
  _visible?: boolean,
): number { return 0; }
export function observeDiagnosticCancellation(_promise: Promise<unknown>): void {}
export function observeDiagnosticCallImport(_promise: Promise<unknown>): void {}
export function recordLoginBoundaryError(_error: unknown, _componentStack?: string): void {}
export function skipLoginDiagnosticStep(
  _key: LoginDiagnosticSwitch,
  _stage: DiagnosticStage,
): boolean { return false; }
