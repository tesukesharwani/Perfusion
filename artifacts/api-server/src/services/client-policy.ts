import type { Request, RequestHandler } from "express";

export type ClientType = "web" | "ios" | "android";

/** Session identity is established once, not reclassified by a call request. */
export const captureClientIdentity: RequestHandler = (req, _res, next) => {
  const establishesSession = req.session?.userId
    || (req.path.startsWith("/api/auth/") && (req.method === "POST" || req.path.endsWith("/callback")));
  if (req.session && establishesSession && !req.session.clientType) {
    const declared = req.get("X-Client-Type");
    const mobile = req.get("X-Mobile-Client") === "1";
    const nativePlatform = declared || (mobile ? req.body?.platform : undefined);
    if (mobile && (nativePlatform === "ios" || nativePlatform === "android")) {
      req.session.clientType = nativePlatform;
    } else if (!mobile || declared === "web") {
      req.session.clientType = "web";
    }
    // Older native clients without a platform can establish it when registering
    // their platform-specific push token. Never mislabel them as a browser.
  }
  if (req.session?.clientType === "web" && req.get("X-Touch-Device") !== undefined) {
    req.session.touchDevice = req.get("X-Touch-Device") === "1";
  }
  next();
};

export function clientPolicyError(
  role: string,
  clientType: ClientType | undefined,
  touchDevice: boolean,
  method: string,
  path: string,
  body: Record<string, unknown> = {},
): { error: string; code: string } | null {
  if (role === "admin") return null;
  const native = clientType === "ios" || clientType === "android";
  const callRoute = path === "/api/call-events"
    || /^\/api\/call\/(?:ring|accept|decline|cancel|end|incoming|status|stream-credentials)(?:\/|$)/.test(path)
    || /^\/api\/bookings\/[^/]+\/call$/.test(path)
    || /^\/api\/bookings\/room\/[^/]+\/daily-token$/.test(path);
  if (role === "care_seeker" && !native && callRoute) {
    return { error: "Calls and video are made from the Perfusion mobile app.", code: "SEEKER_WEB_CALLING_DISABLED" };
  }
  if (path === "/api/push/subscribe" && (!native && (role === "care_seeker" || touchDevice))) {
    return { error: "Web call alerts are available only to desktop Providers.", code: "WEB_PUSH_NOT_ALLOWED" };
  }
  if (!native && role === "care_seeker" && path === "/api/profile/callback-devices" && method === "POST") {
    return { error: "Register your phone or tablet in the Perfusion app to receive calls for this consultation.", code: "NATIVE_DEVICE_REGISTRATION_REQUIRED" };
  }
  if (!native && role === "care_seeker" && /^\/api\/profile\/callback-devices\/[^/]+$/.test(path)
      && method === "PATCH" && Object.keys(body).some(key => key !== "deviceName")) {
    return { error: "On Web, registered devices can only be renamed or deleted.", code: "WEB_DEVICE_RENAME_ONLY" };
  }
  return null;
}

export function enforceClientPolicy(req: Request, role: string) {
  return clientPolicyError(role, req.session?.clientType, !!req.session?.touchDevice, req.method, req.path, req.body);
}
