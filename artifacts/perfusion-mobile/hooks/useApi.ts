import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { fetchWithTimeout, resolveRequestTimeoutMs } from "@/lib/request-timeout";
import { notifySessionUnauthorized } from "@/lib/session-events";
import { mobileRequestHeaders } from "@/lib/request-headers";
import { loginDiagnostic } from "@/lib/ios-login-diagnostics";

const COOKIE_KEY = "perfusion_session_cookie";

// SecureStore is native-only; fall back to in-memory for web previews
let _webCookie: string | null = null;

export function getBaseUrl(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim();
  if (domain) {
    const normalizedDomain = domain.replace(/\/+$/, "");
    return /^https?:\/\//i.test(normalizedDomain)
      ? normalizedDomain
      : `https://${normalizedDomain}`;
  }
  if (Platform.OS !== "web") {
    throw new Error(
      "The mobile API address is missing. Rebuild the app with EXPO_PUBLIC_DOMAIN configured, then try again.",
    );
  }
  return "";
}

export async function getStoredCookie(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return _webCookie;
    return await SecureStore.getItemAsync(COOKIE_KEY);
  } catch {
    return null;
  }
}

export async function storeCookie(cookie: string): Promise<void> {
  if (Platform.OS === "web") {
    _webCookie = cookie;
    return;
  }
  loginDiagnostic("session.secure.begin");
  try {
    await SecureStore.setItemAsync(COOKIE_KEY, cookie);
    loginDiagnostic("session.secure.end");
  } catch (error) {
    loginDiagnostic("session.secure.failed");
    throw error;
  }
}

export async function clearCookie(): Promise<void> {
  if (Platform.OS === "web") {
    _webCookie = null;
    return;
  }
  await SecureStore.deleteItemAsync(COOKIE_KEY);
}

export async function apiFetch(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs, ...fetchOptions } = options;
  const cookie = await getStoredCookie();
  const headers = mobileRequestHeaders(fetchOptions.headers, cookie);
  const resolvedTimeout = resolveRequestTimeoutMs(path, fetchOptions, timeoutMs);
  const response = await fetchWithTimeout(`${getBaseUrl()}${path}`, {
    ...fetchOptions,
    credentials: "include",
    headers,
  }, resolvedTimeout);
  // Authentication endpoints can return 401 for an incorrect password.
  if (response.status === 401 && !path.startsWith("/api/auth/")) {
    notifySessionUnauthorized();
  }
  return response;
}
