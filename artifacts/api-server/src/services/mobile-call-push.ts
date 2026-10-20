import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cert, getApp, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { Expo, type ExpoPushMessage } from "expo-server-sdk";
import { getPool } from "../db";
import { logger } from "../lib/logger";

interface IncomingCallPush {
  bookingId: string;
  sessionGeneration: string;
  callerId: string;
  callerName: string;
  callerRole: "seeker" | "provider";
  recipientInstallationId?: string | null;
  callType: string;
  videoRoomUrl: string;
  mediaProvider: "daily" | "stream";
  serviceName: string;
  subtitle: string;
  nativeDeclineUrl?: string;
  expiresAt?: Date;
}

export interface NativeDeclineAction {
  action: "decline";
  bookingId: string;
  sessionGeneration: string;
  recipientUserId: string;
  installationId: string | null;
  expiresAt: number;
}

function signNativeDecline(payload: string): Buffer | null {
  const secret = process.env.SESSION_SECRET;
  return secret ? createHmac("sha256", secret).update(`native-call-decline:v1:${payload}`).digest() : null;
}

function createNativeDeclineToken(action: NativeDeclineAction): string | null {
  const payload = Buffer.from(JSON.stringify(action)).toString("base64url");
  const signature = signNativeDecline(payload);
  return signature ? `${payload}.${signature.toString("base64url")}` : null;
}

export function verifyNativeDeclineToken(token: unknown): NativeDeclineAction | null {
  if (typeof token !== "string" || token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  const [payload, encodedSignature] = parts;
  const expected = signNativeDecline(payload);
  const signature = Buffer.from(encodedSignature, "base64url");
  if (!expected || signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
  try {
    const action = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!action || action.action !== "decline" ||
        typeof action.bookingId !== "string" || !action.bookingId ||
        typeof action.sessionGeneration !== "string" || !action.sessionGeneration ||
        typeof action.recipientUserId !== "string" || !action.recipientUserId ||
        !(action.installationId === null || (typeof action.installationId === "string" && action.installationId)) ||
        !Number.isSafeInteger(action.expiresAt) || action.expiresAt <= Date.now()) return null;
    return action as NativeDeclineAction;
  } catch {
    return null;
  }
}

type TokenRow = { token: string; platform: string; token_type: string; device_id: string | null };
type IncomingCallTokenLookup = { query: string; values: string[] } | null;
const APP_NAME = "perfusion-call-push";
const PROJECT_ID = "perfusion-4f89a";
let credentialsWarningShown = false;

export function buildIncomingCallTokenLookup(
  userId: string,
  callerRole: IncomingCallPush["callerRole"],
  recipientInstallationId?: string | null,
): IncomingCallTokenLookup {
  if (typeof recipientInstallationId === "string" && recipientInstallationId.trim()) {
    return {
      query: "SELECT token, platform, token_type, device_id FROM mobile_push_tokens WHERE user_id = $1 AND device_id = $2",
      values: [userId, recipientInstallationId],
    };
  }
  if (callerRole === "provider") return null;

  return {
    query: "SELECT token, platform, token_type, device_id FROM mobile_push_tokens WHERE user_id = $1",
    values: [userId],
  };
}

function getFirebaseMessaging() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    if (!credentialsWarningShown) {
      logger.warn("[MobilePush] FIREBASE_SERVICE_ACCOUNT_JSON not configured; native Android calls are unavailable");
      credentialsWarningShown = true;
    }
    return null;
  }

  try {
    const serviceAccount = JSON.parse(raw);
    if (serviceAccount.type !== "service_account" ||
        serviceAccount.project_id !== PROJECT_ID ||
        !serviceAccount.client_email ||
        !serviceAccount.private_key) {
      throw new Error("Firebase service account is invalid or belongs to another project");
    }
    let app;
    try {
      app = getApp(APP_NAME);
    } catch {
      app = initializeApp({ credential: cert(serviceAccount), projectId: PROJECT_ID }, APP_NAME);
    }
    return getMessaging(app);
  } catch (error) {
    logger.error("[MobilePush] Invalid Firebase credentials or wrong project");
    return null;
  }
}

export async function verifyMobileCallPush(): Promise<void> {
  if (!getFirebaseMessaging()) return;
  try {
    // Confirms the service account can authenticate; never log the returned access token.
    await getApp(APP_NAME).options.credential?.getAccessToken();
    logger.info("[MobilePush] Firebase server credentials authenticated");
  } catch {
    logger.error("[MobilePush] Firebase server authentication failed; native calls cannot be delivered");
  }
}

export async function notifyMobileIncomingCall(userId: string, call: IncomingCallPush): Promise<void> {
  const lookup = buildIncomingCallTokenLookup(userId, call.callerRole, call.recipientInstallationId);
  if (!lookup) return;

  const pool = getPool();
  const { rows } = await pool.query<TokenRow>(
    lookup.query,
    lookup.values,
  );
  if (!rows.length) return;

  const androidTokens = rows.filter((row) => row.platform === "android" && row.token_type === "FCM");
  const firebase = androidTokens.length ? getFirebaseMessaging() : null;
  const sentNative = new Set<string>();
  const sentDevices = new Set<string>();
  if (firebase) {
    // FCM data-only messages are parsed by ExpoCallKitTelecomMessagingService before JS starts.
    const incomingCall = {
      eventId: randomUUID(),
      serverCallId: call.bookingId,
      hasVideo: call.callType === "video",
      startedAt: new Date().toISOString(),
      caller: { id: call.callerId, displayName: call.callerName },
      metadata: {
        bookingId: call.bookingId,
        callType: call.callType,
        sessionGeneration: call.sessionGeneration,
        videoRoomUrl: call.videoRoomUrl,
        mediaProvider: call.mediaProvider,
        serviceName: call.serviceName,
        subtitle: call.subtitle,
        patientName: call.callerRole === "seeker" ? call.subtitle : undefined,
      },
    };
    let nativeDeclineUrl: string | null = null;
    try {
      const callback = new URL(call.nativeDeclineUrl || "");
      if (callback.protocol === "https:" && callback.pathname === "/api/call/native-decline" &&
          !callback.username && !callback.password && !callback.search && !callback.hash) {
        nativeDeclineUrl = callback.href;
      }
    } catch {
      // Older callers may omit the optional native fallback; incoming delivery is unchanged.
    }
    if (call.nativeDeclineUrl && !nativeDeclineUrl) {
      logger.warn("[MobilePush] Native decline fallback unavailable: HTTPS callback URL is required");
    }
    if (nativeDeclineUrl && !process.env.SESSION_SECRET) {
      logger.warn("[MobilePush] Native decline fallback unavailable: server signing is not configured");
    }
    // Preserve batches of at most 500; each installation receives its own scoped capability.
    for (let offset = 0; offset < androidTokens.length; offset += 500) {
      const batch = androidTokens.slice(offset, offset + 500);
      try {
        const result = await firebase.sendEach(batch.map((row) => {
          const nativeDeclineToken = nativeDeclineUrl ? createNativeDeclineToken({
            action: "decline",
            bookingId: call.bookingId,
            sessionGeneration: call.sessionGeneration,
            recipientUserId: userId,
            installationId: row.device_id || null,
            expiresAt: call.expiresAt?.getTime() || Date.now() + 45_000,
          }) : null;
          return {
            token: row.token,
            data: {
              messageType: "incomingCall",
              incomingCall: JSON.stringify({
                ...incomingCall,
                metadata: {
                  ...incomingCall.metadata,
                  ...(nativeDeclineToken ? { nativeDeclineToken, nativeDeclineUrl } : {}),
                },
              }),
            },
            android: { priority: "high" as const, ttl: 45_000 },
          };
        }));
        for (let i = 0; i < result.responses.length; i++) {
          const response = result.responses[i];
          if (response.success) {
            sentNative.add(batch[i].token);
            const deviceId = batch[i].device_id;
            if (deviceId) sentDevices.add(deviceId);
          } else {
            const code = response.error?.code;
            logger.warn({ code }, "[MobilePush] Native call delivery failed");
            if (code === "messaging/registration-token-not-registered" ||
                code === "messaging/invalid-registration-token") {
              await pool.query("DELETE FROM mobile_push_tokens WHERE token = $1", [batch[i].token]);
            }
          }
        }
      } catch (error) {
        logger.error({ err: error }, "[MobilePush] Native call delivery failed");
      }
    }
    logger.info({ delivered: sentNative.size, attempted: androidTokens.length }, "[MobilePush] Native incoming calls");
  }

  // Keep Expo notifications for iOS and as an Android fallback when native FCM did not send.
  const expoRows = rows.filter((row) => row.token_type === "EXPO" && Expo.isExpoPushToken(row.token));
  const messages: ExpoPushMessage[] = expoRows
    .filter((row) => row.platform !== "android" || !row.device_id || !sentDevices.has(row.device_id))
    .map((row) => ({
      to: row.token,
      sound: "default",
      title: call.callerRole === "seeker" ? call.callerName : "Incoming Consultation",
      body: call.subtitle,
      data: {
        type: "incoming_call",
        bookingId: call.bookingId,
        callerName: call.callerName,
        callerRole: call.callerRole,
        callType: call.callType,
        sessionGeneration: call.sessionGeneration,
        videoRoomUrl: call.videoRoomUrl,
        subtitle: call.subtitle,
        patientName: call.callerRole === "seeker" ? call.subtitle : undefined,
      },
      priority: "high",
    }));
  if (!messages.length) return;
  const expo = new Expo();
  for (const chunk of expo.chunkPushNotifications(messages)) {
    try {
      const tickets = await expo.sendPushNotificationsAsync(chunk);
      for (let i = 0; i < tickets.length; i++) {
        const ticket = tickets[i];
        if (ticket.status !== "error") continue;
        logger.warn({ error: ticket.details?.error, message: ticket.message }, "[MobilePush] Expo delivery failed");
        if (ticket.details?.error === "DeviceNotRegistered") {
          await pool.query("DELETE FROM mobile_push_tokens WHERE token = $1", [chunk[i].to]);
        }
      }
    } catch (error) {
      logger.error({ err: error }, "[MobilePush] Expo delivery failed");
    }
  }
}

export async function notifyMobileCallEnded(
  userId: string,
  call: { bookingId: string; sessionGeneration: string },
  excludeInstallationId?: string,
): Promise<void> {
  const pool = getPool();
  const { rows } = await pool.query<TokenRow>(
    `SELECT token FROM mobile_push_tokens
     WHERE user_id = $1 AND platform = 'android' AND token_type = 'FCM'
       AND ($2::text IS NULL OR device_id IS DISTINCT FROM $2)`,
    [userId, excludeInstallationId || null],
  );
  if (!rows.length) return;

  const firebase = getFirebaseMessaging();
  if (!firebase) return;

  const callEnded = JSON.stringify({
    bookingId: call.bookingId,
    sessionGeneration: call.sessionGeneration,
  });

  for (let offset = 0; offset < rows.length; offset += 500) {
    const batch = rows.slice(offset, offset + 500);
    try {
      const result = await firebase.sendEachForMulticast({
        tokens: batch.map((row) => row.token),
        data: { messageType: "callEnded", callEnded },
        android: { priority: "high", ttl: 60_000 },
      });

      for (let i = 0; i < result.responses.length; i++) {
        const response = result.responses[i];
        if (response.success) continue;

        const code = response.error?.code;
        logger.warn({ code }, "[MobilePush] Native call cleanup delivery failed");
        if (
          code === "messaging/registration-token-not-registered" ||
          code === "messaging/invalid-registration-token"
        ) {
          await pool.query("DELETE FROM mobile_push_tokens WHERE token = $1", [batch[i].token]);
        }
      }
    } catch (error) {
      logger.error({ err: error }, "[MobilePush] Native call cleanup delivery failed");
    }
  }
}

/** A normal notification, never an incoming-call/Telecom event. */
export async function notifyMobileMissedCall(
  userId: string,
  call: Pick<IncomingCallPush, "bookingId" | "sessionGeneration" | "callerId" | "callerName" | "callerRole" | "callType" | "serviceName" | "recipientInstallationId">,
): Promise<void> {
  if (userId === call.callerId) return;
  const lookup = buildIncomingCallTokenLookup(userId, call.callerRole, call.recipientInstallationId);
  if (!lookup) return;
  const pool = getPool();
  const { rows } = await pool.query<TokenRow>(lookup.query, lookup.values);
  const data = {
    type: "missed_call",
    bookingId: call.bookingId,
    sessionGeneration: call.sessionGeneration,
    callerId: call.callerId,
    callerName: call.callerName,
    callerRole: call.callerRole,
    callType: call.callType,
    serviceName: call.serviceName,
    recipientUserId: userId,
    installationId: call.recipientInstallationId || undefined,
  };
  const title = "Missed consultation call";
  const body = `You missed a ${call.callType === "voice" ? "voice" : "video"} call from ${call.callerName}.`;
  const expoRows = rows.filter(row => row.token_type === "EXPO" && Expo.isExpoPushToken(row.token));
  const deliveredDevices = new Set<string>();
  const expo = new Expo();
  const messages: ExpoPushMessage[] = expoRows.map(row => ({
    to: row.token, title, body, sound: "default", priority: "high", data,
  }));
  for (const chunk of expo.chunkPushNotifications(messages)) {
    try {
      const tickets = await expo.sendPushNotificationsAsync(chunk);
      for (let i = 0; i < tickets.length; i++) {
        const ticket = tickets[i];
        const row = expoRows.find(candidate => candidate.token === chunk[i].to);
        if (ticket.status === "ok") {
          if (row?.device_id) deliveredDevices.add(row.device_id);
        } else {
          logger.warn({ error: ticket.details?.error }, "[MobilePush] Missed-call delivery failed");
          if (ticket.details?.error === "DeviceNotRegistered") {
            await pool.query("DELETE FROM mobile_push_tokens WHERE token = $1", [chunk[i].to]);
          }
        }
      }
    } catch (error) {
      logger.error({ err: error }, "[MobilePush] Missed-call Expo delivery failed");
    }
  }

  // FCM-only installations still receive an ordinary notification. Prefer Expo
  // per device so registering both token types doesn't show two missed calls.
  const nativeRows = rows.filter(row =>
    row.platform === "android" && row.token_type === "FCM" &&
    (row.device_id ? !deliveredDevices.has(row.device_id) : expoRows.length === 0));
  const firebase = nativeRows.length ? getFirebaseMessaging() : null;
  if (!firebase) return;
  for (let offset = 0; offset < nativeRows.length; offset += 500) {
    const batch = nativeRows.slice(offset, offset + 500);
    try {
      const result = await firebase.sendEachForMulticast({
        tokens: batch.map(row => row.token),
        notification: { title, body },
        // expo-notifications unwraps the JSON "body" into content.data on taps.
        data: { type: "missed_call", bookingId: call.bookingId, sessionGeneration: call.sessionGeneration, body: JSON.stringify(data) },
        android: { priority: "high", ttl: 86_400_000, notification: { tag: `missed-call-${call.sessionGeneration}` } },
      });
      for (let i = 0; i < result.responses.length; i++) {
        const response = result.responses[i];
        if (response.success) continue;
        const code = response.error?.code;
        logger.warn({ code }, "[MobilePush] Missed-call FCM delivery failed");
        if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
          await pool.query("DELETE FROM mobile_push_tokens WHERE token = $1", [batch[i].token]);
        }
      }
    } catch (error) {
      logger.error({ err: error }, "[MobilePush] Missed-call FCM delivery failed");
    }
  }
}