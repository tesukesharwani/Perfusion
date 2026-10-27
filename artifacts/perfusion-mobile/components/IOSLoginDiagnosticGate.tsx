import type { ReactNode } from "react";

// The iOS-only file is not resolved by Android or Web.
export function IOSLoginDiagnosticGate({ children }: { children: ReactNode }) {
  return children;
}
