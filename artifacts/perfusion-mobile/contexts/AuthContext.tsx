import * as Notifications from "expo-notifications";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { AppState, Platform } from "react-native";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchWithTimeout } from "@/lib/request-timeout";
import { onSessionUnauthorized } from "@/lib/session-events";
import { clearSessionQueries } from "@/lib/query-session";
import { createMobileAccessAcknowledger } from "@/lib/mobile-access";
import { acknowledgeMobileAccess } from "@workspace/api-client-react";
import { mobileRequestHeaders } from "@/lib/request-headers";
import { loginDiagnostic, skipLoginDiagnosticStep } from "@/lib/ios-login-diagnostics";
import type {
  PasswordResetPassword,
  PasswordResetVerification,
} from "@workspace/api-client-react";
import type {
  ConsultationDevice,
  ConsultationDeviceInput,
  ConsultationDeviceUpdate,
} from "@workspace/api-client-react";

import {
  apiFetch,
  clearCookie,
  getBaseUrl,
  getStoredCookie,
  storeCookie,
} from "@/hooks/useApi";
import { deregisterNativeCallToken } from "@/lib/native-calls";
import { getPushDeviceId } from "@/lib/push-device";

WebBrowser.maybeCompleteAuthSession();

async function registerMobilePushToken(): Promise<void> {
  if (Platform.OS === "web") return;
  loginDiagnostic("push.begin");
  let permissionReadPending = false;
  let permissionRequestPending = false;
  try {
    loginDiagnostic("push.permissions.begin");
    permissionReadPending = true;
    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    permissionReadPending = false;
    loginDiagnostic("push.permissions.end");
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      if (skipLoginDiagnosticStep("skipPushPermissionRequest", "push.permission.skipped")) return;
      loginDiagnostic("push.permission.request");
      permissionRequestPending = true;
      const { status } = await Notifications.requestPermissionsAsync();
      permissionRequestPending = false;
      loginDiagnostic("push.permission.return");
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      loginDiagnostic("push.permission.denied");
      return;
    }

    loginDiagnostic("push.token.begin");
    const tokenData = await Notifications.getExpoPushTokenAsync();
    loginDiagnostic("push.token.end");
    loginDiagnostic("push.register.begin");
    await apiFetch("/api/push/mobile-token", {
      method: "POST",
      body: JSON.stringify({
        token: tokenData.data,
        platform: Platform.OS,
        deviceId: await getPushDeviceId(),
      }),
    });
    loginDiagnostic("push.register.end");
  } catch {
    if (permissionReadPending) loginDiagnostic("push.permissions.failed");
    if (permissionRequestPending) loginDiagnostic("push.permission.failed");
    loginDiagnostic("push.failed");
    // Non-fatal — push notifications are optional
  }
}

async function deregisterMobilePushToken(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const tokenData = await Notifications.getExpoPushTokenAsync();
    await apiFetch("/api/push/mobile-token", {
      method: "DELETE",
      body: JSON.stringify({ token: tokenData.data }),
    });
  } catch {}
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  approved: boolean;
  firstName?: string;
  lastName?: string;
  approvalStatus?: string;
  requiresAgreement?: boolean;
  emailVerified: boolean;
  needsVerification: boolean;
  phone?: string;
  hospitalName?: string;
  hospitalAddress?: string;
  hospitalCity?: string;
  city?: string;
  location?: string;
  googleId?: string;
  appleSubject?: string;
  needsProfile: boolean;
}

export interface CallbackDevice {
  isActive: boolean;
  id: string;
  staffName: string | null;
  deviceName: string;
  phoneNumber: string;
  installationId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegistrationInput {
  role: "care_seeker" | "provider";
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  hospitalName: string;
  hospitalAddress: string;
  hospitalCity?: string;
  hospitalRegistrationNo: string;
  hospitalRegisteredOrg: string;
  registrationDocumentUrl?: string;
  phone?: string;
  providerType?: "lab" | "consultant" | "hospital" | "transport";
  description?: string;
  location?: string;
}

export interface ProfileCompletionInput {
  role: "care_seeker" | "provider";
  hospitalName: string;
  hospitalAddress: string;
  hospitalCity?: string;
  hospitalRegistrationNo: string;
  hospitalRegisteredOrg: string;
  phone?: string;
  providerType?: "lab" | "consultant" | "hospital" | "transport" | "teleradiology";
  description?: string;
  location?: string;
}

function normalizeUser(data: Record<string, unknown>): User {
  const firstName = typeof data.firstName === "string" ? data.firstName : "";
  const lastName = typeof data.lastName === "string" ? data.lastName : "";
  const email = typeof data.email === "string" ? data.email : "";
  const approvalStatus =
    typeof data.approvalStatus === "string" ? data.approvalStatus : undefined;
  const fullName = `${firstName} ${lastName}`.trim();
  const role = typeof data.role === "string" ? data.role : "care_seeker";
  const hospitalName =
    typeof data.hospitalName === "string" && data.hospitalName.trim()
      ? data.hospitalName
      : undefined;
  const hospitalAddress =
    typeof data.hospitalAddress === "string" && data.hospitalAddress.trim()
      ? data.hospitalAddress
      : undefined;
  const city =
    typeof data.city === "string" && data.city.trim()
      ? data.city
      : typeof data.providerCity === "string" && data.providerCity.trim()
        ? data.providerCity
        : undefined;
  const location =
    typeof data.location === "string" && data.location.trim()
      ? data.location
      : typeof data.providerLocation === "string" && data.providerLocation.trim()
        ? data.providerLocation
        : undefined;
  const googleAccount =
    typeof data.googleId === "string" && data.googleId.length > 0;
  const appleAccount = typeof data.appleSubject === "string" && data.appleSubject.length > 0;

  return {
    id: String(data.id ?? ""),
    email,
    name:
      (typeof data.name === "string" && data.name.trim()) ||
      fullName ||
      email,
    role,
    approved: data.approved === true || approvalStatus === "approved",
    firstName: firstName || undefined,
    lastName: lastName || undefined,
    approvalStatus,
    requiresAgreement: data.requiresAgreement === true,
    emailVerified: data.emailVerified === true,
    needsVerification: role !== "admin" && !googleAccount
      && (data.needsVerification === true || data.emailVerified !== true),
    phone: typeof data.phone === "string" ? data.phone : undefined,
    hospitalName,
    hospitalAddress,
    hospitalCity: typeof data.hospitalCity === "string" ? data.hospitalCity : undefined,
    city,
    location,
    googleId: typeof data.googleId === "string" ? data.googleId : undefined,
    appleSubject: appleAccount ? data.appleSubject as string : undefined,
    needsProfile:
      data.needsProfile === true ||
      ((googleAccount || appleAccount) && role !== "admin" && !hospitalName),
  };
}

async function storeSessionFromResponse(response: Response): Promise<void> {
  loginDiagnostic("session.response.begin");
  try {
    const setCookieHeader = response.headers.get("set-cookie");
    const match = setCookieHeader?.match(/(?:^|,\s*)connect\.sid=([^;,\s]+)/i);
    if (match) {
      await storeCookie(`connect.sid=${match[1]}`);
      loginDiagnostic("session.response.end");
      return;
    }
    if (Platform.OS !== "web") {
      throw new Error(
        "The app could not securely save your sign-in session. Please try again.",
      );
    }
    loginDiagnostic("session.response.end");
  } catch (error) {
    loginDiagnostic("session.response.failed");
    throw error;
  }
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  callbackDevices: CallbackDevice[];
  callbackDevicesLoading: boolean;
  callbackDevicesError: string | null;
  refreshCallbackDevices: () => Promise<void>;
  createCallbackDevice: (input: ConsultationDeviceInput) => Promise<CallbackDevice>;
  updateCallbackDevice: (id: string, input: ConsultationDeviceUpdate) => Promise<CallbackDevice>;
  deleteCallbackDevice: (id: string) => Promise<void>;
  login: (email: string, password: string) => Promise<User>;
  loginWithGoogle: () => Promise<User | null>;
  loginWithApple: (role?: "care_seeker" | "provider") => Promise<User | null>;
  register: (input: RegistrationInput) => Promise<void>;
  completeProfile: (input: ProfileCompletionInput) => Promise<User>;
  verifyEmail: (code: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  verifyPasswordReset: (email: string, code: string) => Promise<User>;
  changePasswordAfterRecovery: (password: string) => Promise<void>;
  finishPasswordReset: () => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  acceptAgreement: (version: string) => Promise<void>;
  checkAgreement: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const sessionEpoch = useRef(0);
  const agreementAcceptanceRevision = useRef(0);
  const emailVerificationRevision = useRef(0);
  const currentUser = useRef<User | null>(null);
  const recoveryAccountId = useRef<string | null>(null);
  const credentialRevision = useRef(0);
  const credentialWrites = useRef(0);
  const mobileAccess = useRef<ReturnType<typeof createMobileAccessAcknowledger> | null>(null);
  if (!mobileAccess.current) {
    mobileAccess.current = createMobileAccessAcknowledger(
      Platform.OS,
      () => ({
        account: currentUser.current,
        epoch: `${sessionEpoch.current}:${credentialRevision.current}`,
        recovering: credentialWrites.current > 0 || recoveryAccountId.current === currentUser.current?.id,
      }),
      async (isCurrent) => {
        const cookie = await getStoredCookie();
        // Bind this request to the accepted account's credential. Never read a
        // new account's cookie after an account switch while SecureStore waits.
        if (!cookie || !isCurrent()) throw new Error("Session changed");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15_000);
        try {
          await acknowledgeMobileAccess({
            headers: mobileRequestHeaders(undefined, cookie),
            credentials: "include",
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      },
    );
  }
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [callbackDevices, setCallbackDevices] = useState<CallbackDevice[]>([]);
  const [callbackDevicesLoading, setCallbackDevicesLoading] = useState(true);
  const [callbackDevicesError, setCallbackDevicesError] = useState<string | null>(null);

  const refreshCallbackDevices = async () => {
    loginDiagnostic("auth.callback.begin");
    const epoch = sessionEpoch.current;
    if (currentUser.current?.needsVerification) {
      setCallbackDevices([]);
      setCallbackDevicesError(null);
      setCallbackDevicesLoading(false);
      return;
    }
    setCallbackDevicesLoading(true);
    setCallbackDevicesError(null);
    try {
      const response = await apiFetch("/api/profile/callback-devices");
      const body = await response.json().catch(() => []);
      if (!response.ok) throw new Error(body.message || "Could not load callback devices. Try again.");
      if (!Array.isArray(body)) throw new Error("The callback device directory returned an invalid response.");
      if (epoch !== sessionEpoch.current) return;
      setCallbackDevices(body as CallbackDevice[]);
      loginDiagnostic("auth.callback.end");
    } catch (error) {
      loginDiagnostic("auth.callback.failed");
      if (epoch === sessionEpoch.current) setCallbackDevicesError(error instanceof Error ? error.message : "Could not load callback devices.");
    } finally {
      if (epoch === sessionEpoch.current) setCallbackDevicesLoading(false);
    }
  };

  const createCallbackDevice = async (input: ConsultationDeviceInput): Promise<CallbackDevice> => {
    const response = await apiFetch("/api/profile/callback-devices", {
      method: "POST",
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(body.message || "Could not register this callback device.");
    }
    await refreshCallbackDevices();
    return body as CallbackDevice;
  };

  const updateCallbackDevice = async (id: string, input: ConsultationDeviceUpdate): Promise<CallbackDevice> => {
    const response = await apiFetch(`/api/profile/callback-devices/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || "Could not update this callback device.");
    await refreshCallbackDevices();
    return body as CallbackDevice;
  };

  const deleteCallbackDevice = async (id: string): Promise<void> => {
    const response = await apiFetch(`/api/profile/callback-devices/${encodeURIComponent(id)}`, { method: "DELETE" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || "Could not remove this callback device.");
    await refreshCallbackDevices();
  };

  const applyAuthenticatedUser = async (
    data: Record<string, unknown>,
    recovery?: boolean,
  ): Promise<User> => {
    loginDiagnostic("auth.apply.begin");
    try {
      loginDiagnostic("auth.normalize.begin");
      const authenticatedUser = normalizeUser(data);
      loginDiagnostic("auth.normalize.end");
      if (currentUser.current?.id !== authenticatedUser.id) {
        sessionEpoch.current += 1;
        clearSessionQueries(queryClient);
        setCallbackDevices([]);
      }
      loginDiagnostic("auth.publish.begin");
      currentUser.current = authenticatedUser;
      setUser(authenticatedUser);
      loginDiagnostic("auth.publish.return");
      if (recovery === true) recoveryAccountId.current = authenticatedUser.id;
      else if (recovery === false || recoveryAccountId.current !== authenticatedUser.id) recoveryAccountId.current = null;
      mobileAccess.current?.();
      if (
        authenticatedUser.role !== "care_seeker" ||
        authenticatedUser.needsVerification ||
        authenticatedUser.needsProfile ||
        authenticatedUser.approvalStatus !== "approved"
      ) {
        setCallbackDevices([]);
        setCallbackDevicesError(null);
        setCallbackDevicesLoading(false);
      } else {
        // The directory has its own loading gate; it must not delay login/startup.
        void refreshCallbackDevices();
      }
      loginDiagnostic("auth.apply.end");
      return authenticatedUser;
    } catch (error) {
      loginDiagnostic("auth.apply.failed");
      throw error;
    }
  };

  const applySessionResponse = async (
    response: Response,
    data: Record<string, unknown>,
    recovery = false,
  ): Promise<User> => {
    // Tracking-only transition guard: SecureStore can expose a new account's
    // cookie before its write promise returns and that account is published.
    // Invalidate pending deliveries before any credential write begins.
    credentialRevision.current += 1;
    credentialWrites.current += 1;
    let published = false;
    try {
      await storeSessionFromResponse(response);
      const account = await applyAuthenticatedUser(data, recovery);
      published = true;
      return account;
    } finally {
      credentialWrites.current -= 1;
      if (published) mobileAccess.current?.();
    }
  };

  const refreshUser = async () => {
    const epoch = sessionEpoch.current;
    const acceptanceRevision = agreementAcceptanceRevision.current;
    const verificationRevision = emailVerificationRevision.current;
    try {
      const res = await apiFetch("/api/auth/user");
      if (epoch !== sessionEpoch.current) return;
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        if (epoch !== sessionEpoch.current) return;
        // An older refresh must not restore "pending" after a successful signature.
        if (acceptanceRevision !== agreementAcceptanceRevision.current && data.id === currentUser.current?.id) {
          data.requiresAgreement = currentUser.current?.requiresAgreement;
        }
        // A refresh started before verification must not undo the acknowledged
        // result or replace its freshly reconciled agreement requirements.
        if (verificationRevision !== emailVerificationRevision.current && data.id === currentUser.current?.id) {
          data.emailVerified = currentUser.current?.emailVerified;
          data.needsVerification = currentUser.current?.needsVerification;
          data.requiresAgreement = currentUser.current?.requiresAgreement;
        }
        await applyAuthenticatedUser(data);
      } else if (res.status === 401) {
        sessionEpoch.current += 1;
        currentUser.current = null;
        clearSessionQueries(queryClient);
        await clearCookie();
        setUser(null);
        setCallbackDevices([]);
        setCallbackDevicesLoading(false);
      }
    } catch {
      // A temporary network/server failure is not evidence of an expired session.
      if (!currentUser.current && epoch === sessionEpoch.current) {
        setCallbackDevicesLoading(false);
      }
    }
  };

  const applyAcceptedAgreement = (accountId: string, epoch: number) => {
    if (epoch !== sessionEpoch.current || currentUser.current?.id !== accountId) {
      throw new Error("The signed-in account changed. Please sign in again.");
    }
    agreementAcceptanceRevision.current += 1;
    const updated = { ...currentUser.current, requiresAgreement: false };
    currentUser.current = updated;
    setUser(updated);
  };

  const checkAgreement = async (): Promise<boolean> => {
    const epoch = sessionEpoch.current;
    const account = currentUser.current;
    if (!account || account.role !== "provider") throw new Error("Please sign in as a Care Provider.");
    const response = await apiFetch("/api/agreements/check");
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result.signed !== "boolean") throw new Error("Could not load your agreement status. Please try again.");
    if (result.signed) applyAcceptedAgreement(account.id, epoch);
    return result.signed;
  };

  const acceptAgreement = async (version: string): Promise<void> => {
    const epoch = sessionEpoch.current;
    const account = currentUser.current;
    if (!account || account.role !== "provider") throw new Error("Please sign in as a Care Provider.");
    const response = await apiFetch("/api/agreements/sign", {
      method: "POST",
      body: JSON.stringify({ version }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.signed !== true) throw new Error(result.message || "Could not record acceptance. Please try again.");
    applyAcceptedAgreement(account.id, epoch);
  };

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let checking = false;
    const recheck = () => {
      if (!currentUser.current || checking) return;
      checking = true;
      void refreshUser().finally(() => { checking = false; });
    };
    const unsubscribe = onSessionUnauthorized(recheck);
    // Generated API queries use their own fetcher; observe their explicit 401s too.
    const unsubscribeQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "error") return;
      const error = event.query.state.error;
      if (error && typeof error === "object" && "status" in error && error.status === 401) recheck();
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") recheck();
    });
    return () => {
      unsubscribe();
      unsubscribeQueries();
      appState.remove();
    };
  }, [queryClient]);

  const login = async (email: string, password: string): Promise<User> => {
    loginDiagnostic("login.request");
    try {
      const res = await fetchWithTimeout(`${getBaseUrl()}/api/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Mobile-Client": "1",
          "X-Client-Type": Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
        },
        body: JSON.stringify({ email, password }),
      });
      loginDiagnostic("login.response");
      loginDiagnostic("login.json.begin");
      const data = (await res.json().catch(() => {
        loginDiagnostic("login.json.failed");
        return {};
      })) as Record<string, unknown>;
      loginDiagnostic("login.json.end");
      if (!res.ok) {
        loginDiagnostic("login.rejected");
        const msg =
          typeof data.message === "string" ? data.message : "Login failed";
        throw new Error(msg);
      }
      const authenticatedUser = await applySessionResponse(res, data);
      // Register Expo push token after successful login (non-blocking)
      registerMobilePushToken().catch(() => {});
      loginDiagnostic("login.return");
      return authenticatedUser;
    } catch (error) {
      loginDiagnostic("login.failed");
      throw error;
    }
  };

  const loginWithGoogle = async (): Promise<User | null> => {
    if (Platform.OS === "web") {
      throw new Error("Google mobile sign-in is available in the Android and iOS apps.");
    }
    // The backend redirects to this fixed native URI. Do not derive it with
    // createURL: Expo Go may generate an exp:// callback instead.
    const redirectUri = "perfusion-mobile://auth/callback";
    const baseUrl = getBaseUrl();
    const codeVerifier = `${Crypto.randomUUID()}${Crypto.randomUUID()}`
      .replace(/-/g, "");
    const codeChallenge = (
      await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        codeVerifier,
        { encoding: Crypto.CryptoEncoding.BASE64 },
      )
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const result = await WebBrowser.openAuthSessionAsync(
      `${baseUrl}/api/auth/google/mobile?code_challenge=${encodeURIComponent(codeChallenge)}`,
      redirectUri,
    );
    if (result.type === "cancel" || result.type === "dismiss") return null;
    if (result.type !== "success" || !result.url) {
      throw new Error("Google sign-in could not be completed.");
    }

    const callback = Linking.parse(result.url);
    const callbackParams = callback.queryParams ?? {};
    const hasOnlyExpectedCallbackParam =
      Object.keys(callbackParams).length === 1 &&
      (typeof callbackParams.ticket === "string" ||
        typeof callbackParams.error === "string");
    if (
      callback.scheme !== "perfusion-mobile" ||
      callback.hostname !== "auth" ||
      (callback.path !== "callback" && callback.path !== "/callback") ||
      !hasOnlyExpectedCallbackParam
    ) {
      throw new Error("Google sign-in returned an unexpected callback. Please try again.");
    }
    const oauthError =
      typeof callbackParams.error === "string"
        ? callbackParams.error
        : null;
    if (oauthError) {
      if (oauthError === "google_unconfigured") {
        throw new Error(
          "Google sign-in is not configured for this environment. Ask your administrator to enable Google sign-in, or use email sign-in.",
        );
      }
      if (oauthError === "invalid_state") {
        throw new Error("Google sign-in expired. Please try again.");
      }
      throw new Error("Google sign-in was not completed. Please try again.");
    }
    const ticket =
      typeof callbackParams.ticket === "string"
        ? callbackParams.ticket
        : null;
    if (!ticket || !/^[a-f0-9]{64}$/.test(ticket)) {
      throw new Error("Google sign-in did not return a valid authorization.");
    }

    const response = await fetchWithTimeout(
      `${baseUrl}/api/auth/google/mobile/exchange`,
      {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Mobile-Client": "1",
          "X-Client-Type": Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
        },
        body: JSON.stringify({ ticket, codeVerifier }),
      },
    );
    loginDiagnostic("google.exchange.response");
    loginDiagnostic("google.exchange.json.begin");
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    loginDiagnostic("google.exchange.json.end");
    if (!response.ok) {
      throw new Error(
        typeof data.message === "string"
          ? data.message
          : "Could not complete Google sign-in.",
      );
    }
    const authenticatedUser = await applySessionResponse(response, data);
    registerMobilePushToken().catch(() => {});
    return authenticatedUser;
  };

  const appleInProgress = useRef(false);
  const loginWithApple = async (role?: "care_seeker" | "provider"): Promise<User | null> => {
    if (Platform.OS !== "ios") throw new Error("Apple sign-in is available in the iOS app only.");
    if (appleInProgress.current) return null;
    appleInProgress.current = true;
    try {
      const codeVerifier = `${Crypto.randomUUID()}${Crypto.randomUUID()}`.replace(/-/g, "");
      const codeChallenge = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,
        codeVerifier, { encoding: Crypto.CryptoEncoding.BASE64 }))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      const headers = { "Content-Type": "application/json", "X-Mobile-Client": "1", "X-Client-Type": "ios" };
      const challengeResponse = await fetchWithTimeout(`${getBaseUrl()}/api/auth/apple/native-challenge`, {
        method: "POST", credentials: "include", headers, body: JSON.stringify({ codeChallenge, role }),
      });
      const challenge = await challengeResponse.json().catch(() => ({}));
      if (!challengeResponse.ok || typeof challenge.transactionId !== "string" ||
          !/^[a-f0-9]{64}$/.test(challenge.transactionId) || typeof challenge.nonce !== "string" ||
          !/^[a-f0-9]{64}$/.test(challenge.nonce)) throw new Error("Apple sign-in is unavailable. Please try again later.");
      const { requestAppleCredential } = await import("@/lib/apple-authentication");
      const credential = await requestAppleCredential(challenge.nonce, challenge.transactionId);
      if (!credential) return null;
      const response = await fetchWithTimeout(`${getBaseUrl()}/api/auth/apple/native`, {
        method: "POST", credentials: "include", headers,
        body: JSON.stringify({ transactionId: challenge.transactionId, codeVerifier, ...credential }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.message === "string" ? data.message : "Could not complete Apple sign-in.");
      const authenticatedUser = await applySessionResponse(response, data);
      registerMobilePushToken().catch(() => {});
      return authenticatedUser;
    } finally { appleInProgress.current = false; }
  };

  const register = async (input: RegistrationInput) => {
    const res = await fetchWithTimeout(`${getBaseUrl()}/api/auth/register`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Mobile-Client": "1",
        "X-Client-Type": Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
      },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(typeof data.message === "string" ? data.message : "Registration failed");
    }
    await applySessionResponse(res, data);
    setCallbackDevices([]);
    setCallbackDevicesLoading(false);
    setCallbackDevicesError(null);
  };

  const verifyEmail = async (code: string) => {
    const epoch = sessionEpoch.current;
    const account = currentUser.current;
    if (!account) throw new Error("Verification failed.");
    const res = await apiFetch("/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(typeof data.message === "string" ? data.message : "Verification failed");
    }
    if (data.id !== account.id || data.emailVerified !== true) {
      throw new Error("Verification failed.");
    }
    // The verification response lacks agreement metadata. Refresh it before
    // proceeding; on a temporary failure keep approved Providers fail-closed.
    let verifiedUser: Record<string, unknown> = {
      ...data,
      needsVerification: false,
      requiresAgreement: account.requiresAgreement === true
        || (data.role === "provider" && data.approvalStatus === "approved"),
    };
    let sessionExpired = false;
    try {
      const accountResponse = await apiFetch("/api/auth/user");
      sessionExpired = accountResponse.status === 401;
      if (accountResponse.ok) {
        const latest = await accountResponse.json() as Record<string, unknown>;
        if (latest.id === account.id && latest.emailVerified === true) {
          verifiedUser = { ...latest, needsVerification: false };
        }
      }
    } catch {
      // Verification already succeeded: do not require reusing a consumed code.
    }
    if (epoch !== sessionEpoch.current || currentUser.current?.id !== account.id) {
      throw new Error("Verification failed.");
    }
    if (sessionExpired) {
      await refreshUser();
      throw new Error("Verification failed.");
    }
    emailVerificationRevision.current += 1;
    await applyAuthenticatedUser(verifiedUser);
  };

  const resendVerification = async () => {
    const res = await apiFetch("/api/auth/resend-verification", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(typeof data.message === "string" ? data.message : "Could not resend the code");
    }
  };

  const verifyPasswordReset = async (
    email: string,
    code: string,
  ): Promise<User> => {
    const payload: PasswordResetVerification = { email, code };
    const response = await fetchWithTimeout(
      `${getBaseUrl()}/api/auth/password-reset/verify`,
      {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Mobile-Client": "1",
          "X-Client-Type": Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
        },
        body: JSON.stringify(payload),
      },
    );
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      throw new Error(
        typeof data.message === "string"
          ? data.message
          : "Could not verify the recovery code.",
      );
    }
    return applySessionResponse(response, data, true);
  };

  const changePasswordAfterRecovery = async (password: string) => {
    const accountId = currentUser.current?.id;
    const epoch = sessionEpoch.current;
    const payload: PasswordResetPassword = { password };
    const response = await apiFetch("/api/auth/password-reset/change", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      throw new Error(
        typeof data.message === "string"
          ? data.message
          : "Could not update the password.",
      );
    }
    if (epoch === sessionEpoch.current && accountId === currentUser.current?.id) {
      recoveryAccountId.current = null;
      mobileAccess.current?.();
    }
  };

  const finishPasswordReset = async () => {
    const accountId = currentUser.current?.id;
    const epoch = sessionEpoch.current;
    const response = await apiFetch("/api/auth/password-reset/continue", {
      method: "POST",
    });
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      throw new Error(
        typeof data.message === "string"
          ? data.message
          : "Could not finish account recovery.",
      );
    }
    if (epoch === sessionEpoch.current && accountId === currentUser.current?.id) {
      recoveryAccountId.current = null;
      mobileAccess.current?.();
    }
  };

  const completeProfile = async (
    input: ProfileCompletionInput,
  ): Promise<User> => {
    const response = await apiFetch("/api/auth/complete-profile", {
      method: "POST",
      body: JSON.stringify(input),
    });
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      throw new Error(
        typeof data.message === "string"
          ? data.message
          : "Could not complete your profile.",
      );
    }
    return applyAuthenticatedUser({ ...data, needsProfile: false });
  };

  const logout = async () => {
    // Invalidate late auth/directory responses before waiting on token deregistration.
    sessionEpoch.current += 1;
    currentUser.current = null;
    clearSessionQueries(queryClient);
    // Remove both device tokens while the user's session still authenticates these requests.
    await Promise.allSettled([deregisterMobilePushToken(), deregisterNativeCallToken()]);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {}
    await clearCookie();
    setUser(null);
    // Hidden mounted queries may have completed during the logout requests.
    clearSessionQueries(queryClient);
    setCallbackDevices([]);
    setCallbackDevicesError(null);
    setCallbackDevicesLoading(false);
  };

  return (
    <AuthContext.Provider value={{
      user, loading, login, loginWithGoogle, loginWithApple, register, completeProfile,
      verifyEmail, resendVerification, verifyPasswordReset,
      changePasswordAfterRecovery, finishPasswordReset, logout, refreshUser, acceptAgreement, checkAgreement,
      callbackDevices, callbackDevicesLoading, callbackDevicesError,
      refreshCallbackDevices, createCallbackDevice, updateCallbackDevice, deleteCallbackDevice,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
