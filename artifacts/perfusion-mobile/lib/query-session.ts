import type { QueryClient } from "@tanstack/react-query";
import { loginDiagnostic, observeDiagnosticCancellation } from "./ios-login-diagnostics";

/** Cancel first: a late response must not repopulate a new account's cache. */
export function clearSessionQueries(client: QueryClient) {
  loginDiagnostic("cache.cancel.begin");
  try {
    const cancellation = client.cancelQueries();
    loginDiagnostic("cache.cancel.return");
    observeDiagnosticCancellation(cancellation);
  } catch (error) {
    loginDiagnostic("cache.cancel.threw");
    throw error;
  }
  loginDiagnostic("cache.clear.begin");
  try {
    client.clear();
    loginDiagnostic("cache.clear.return");
  } catch (error) {
    loginDiagnostic("cache.clear.threw");
    throw error;
  }
}