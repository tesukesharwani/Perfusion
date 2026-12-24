import type { Express, Request, Response } from "express";
import { z } from "zod/v4";
import { getPool } from "../db";
import { getUserById } from "./index";
import { recordConfirmedWebAccess } from "../services/mobile-access";
import { AppleAccountError, resolveAppleAccount } from "./apple-identity";
import {
  allowAppleAttempt, appleConfig, challengePattern, consumeAppleTransaction,
  createAppleTransaction, digest, encryptAppleRefreshToken, exchangeAppleCode,
  random, transactionPattern, verifyAppleIdentity,
} from "./apple-security";

const bindingCookie = "__Host-perfusion-apple";
const role = z.enum(["care_seeker", "provider"]).optional();
const optionalName = z.string().trim().max(100).optional();
const nativeInput = z.object({
  transactionId: z.string().regex(transactionPattern),
  codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  identityToken: z.string().min(1).max(16_384),
  authorizationCode: z.string().min(1).max(4_096),
  firstName: optionalName, lastName: optionalName,
}).strict();

export function appleDestination(user: { role?: string | null; hospitalName?: string | null;
  approvalStatus?: string | null }, requiresAgreement: boolean, roleHint?: string) {
  if (user.role !== "admin" && !user.hospitalName) {
    return `/complete-profile${roleHint ? `?role=${roleHint}` : ""}`;
  }
  if (user.role !== "admin" && user.approvalStatus !== "approved") return "/pending-approval";
  if (requiresAgreement) return "/agreement";
  return user.role === "admin" ? "/admin" : user.role === "provider" ? "/provider" : "/user";
}

function browserBinding(req: Request) {
  const entries = (req.headers.cookie ?? "").split(";").map(value => value.trim())
    .filter(value => value.startsWith(`${bindingCookie}=`));
  if (entries.length !== 1) return null;
  const value = entries[0].slice(bindingCookie.length + 1);
  return transactionPattern.test(value) ? digest(value) : null;
}
const cookieOptions = { httpOnly: true, secure: true, sameSite: "none" as const, path: "/" };

export function registerAppleRoutes(app: Express, dependencies: {
  requiresAgreement: (user: any) => Promise<boolean>;
  mobileUser: (req: Request, user: any) => Promise<any>;
}) {
  const config = appleConfig();
  const webEnabled = !!(config?.serviceId && config.redirectUri);
  const webOrigin = webEnabled ? new URL(config!.redirectUri!).origin : null;
  const failUrl = (reason: string) => `${webOrigin ?? ""}/login?error=apple_${reason}`;
  const throttle = (req: Request, res: Response) => {
    // captureClientIdentity runs before routes. On Apple's cross-site POST the
    // normal Lax cookie can be absent: do not save its new anonymous placeholder
    // and overwrite an existing browser login on cancellation/rejection.
    if (!req.session.userId) {
      delete req.session.clientType;
      delete req.session.touchDevice;
    }
    res.set("Cache-Control", "no-store");
    if (!allowAppleAttempt(req.ip ?? "unknown")) {
      res.status(429).json({ message: "Too many sign-in attempts. Please try again later." }); return false;
    }
    return true;
  };
  async function session(req: Request, userId: string, platform: "web" | "ios") {
    const user = await getUserById(userId);
    if (!user?.isActive) throw new AppleAccountError("unavailable");
    await new Promise<void>((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.userId = user.id;
    req.session.clientType = platform;
    await new Promise<void>((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    let requiresAgreement = user.role !== "admin" && user.approvalStatus === "approved";
    try { requiresAgreement = await dependencies.requiresAgreement(user); } catch { /* fail closed */ }
    return { ...await dependencies.mobileUser(req, user), requiresAgreement,
      needsProfile: user.role !== "admin" && !user.hospitalName };
  }

  app.get("/api/auth/apple/availability", (_req, res) => {
    res.set("Cache-Control", "no-store").json({
      web: webEnabled, ios: !!config, android: false,
      webStartUrl: webOrigin ? `${webOrigin}/api/auth/apple` : null,
    });
  });
  app.get("/api/auth/apple", async (req, res): Promise<void> => {
    if (!throttle(req, res)) return;
    if (!config || !webEnabled) { res.redirect(failUrl("unavailable")); return; }
    const parsed = z.object({ role }).strict().safeParse(req.query);
    if (!parsed.success) { res.redirect(failUrl("failed")); return; }
    try {
      const binding = random();
      const nonce = random();
      const state = await createAppleTransaction(getPool(), {
        platform: "web", binding: digest(binding), nonce, role: parsed.data.role,
      });
      res.cookie(bindingCookie, binding, { ...cookieOptions, maxAge: 5 * 60_000 });
      const url = new URL("https://appleid.apple.com/auth/authorize");
      for (const [key, value] of Object.entries({
        client_id: config.serviceId!, redirect_uri: config.redirectUri!,
        response_type: "code", response_mode: "form_post", scope: "name email", state, nonce,
      })) url.searchParams.set(key, value);
      res.redirect(url.toString());
    } catch {
      req.log?.warn("Apple sign-in start failed");
      res.redirect(failUrl("failed"));
    }
  });
  app.post("/api/auth/apple/callback", async (req, res): Promise<void> => {
    if (!throttle(req, res)) return;
    if (!config || !webEnabled) { res.redirect(303, failUrl("unavailable")); return; }
    // No reliance on the normal SameSite=Lax session cookie on Apple's form POST.
    const binding = browserBinding(req);
    res.clearCookie(bindingCookie, cookieOptions);
    const parsed = z.object({
      state: z.string().regex(transactionPattern),
      code: z.string().min(1).max(4_096).optional(),
      error: z.string().max(100).optional(),
      user: z.string().max(4_096).optional(),
      id_token: z.string().max(16_384).optional(),
    }).strict().safeParse(req.body);
    if (!binding || !parsed.success) { res.redirect(303, failUrl("failed")); return; }
    try {
      const transaction = await consumeAppleTransaction(getPool(), parsed.data.state, "web", binding);
      if (!transaction) { res.redirect(303, failUrl("failed")); return; }
      if (parsed.data.error) {
        res.redirect(303, parsed.data.error === "user_cancelled_authorize"
          ? `${webOrigin}/login` : failUrl("failed")); return;
      }
      if (!parsed.data.code) { res.redirect(303, failUrl("failed")); return; }
      const exchanged = await exchangeAppleCode(config, parsed.data.code, "web");
      const claims = await verifyAppleIdentity(exchanged.idToken, config.serviceId!, transaction.nonce);
      let name: { firstName?: string; lastName?: string } = {};
      if (parsed.data.user) {
        // Apple supplies the name only on initial authorization; never trust its email.
        const profile = z.object({ name: z.object({ firstName: optionalName, lastName: optionalName }).optional() })
          .safeParse(JSON.parse(parsed.data.user));
        if (profile.success) name = profile.data.name ?? {};
      }
      const id = await resolveAppleAccount(getPool(), claims, name, transaction.role);
      const encryptedToken = encryptAppleRefreshToken(exchanged.refreshToken);
      if (encryptedToken) {
        await getPool().query(`UPDATE users SET apple_refresh_token = $1 WHERE id = $2`, [encryptedToken, id]);
      }
      const user = await session(req, id, "web");
      void recordConfirmedWebAccess(getPool(), req, user);
      res.redirect(303, `${webOrigin}${appleDestination(user, user.requiresAgreement, transaction.role)}`);
    } catch (error) {
      req.log?.warn("Apple sign-in callback rejected");
      res.redirect(303, failUrl(error instanceof AppleAccountError ? error.reason : "failed"));
    }
  });
  app.post("/api/auth/apple/native-challenge", async (req, res): Promise<void> => {
    if (!throttle(req, res)) return;
    if (!config) { res.status(503).json({ message: "Apple sign-in is unavailable." }); return; }
    const parsed = z.object({ codeChallenge: z.string().regex(challengePattern), role }).strict().safeParse(req.body);
    if (req.get("X-Mobile-Client") !== "1" || req.get("X-Client-Type") !== "ios" || !parsed.success) {
      res.status(400).json({ message: "Invalid sign-in request." }); return;
    }
    try {
      const nonce = random();
      const transactionId = await createAppleTransaction(getPool(), {
        platform: "ios", binding: parsed.data.codeChallenge, nonce, role: parsed.data.role,
      });
      res.json({ transactionId, nonce });
    } catch {
      req.log?.warn("Apple native challenge unavailable");
      res.status(503).json({ message: "Apple sign-in is unavailable." });
    }
  });
  app.post("/api/auth/apple/native", async (req, res): Promise<void> => {
    if (!throttle(req, res)) return;
    if (!config) { res.status(503).json({ message: "Apple sign-in is unavailable." }); return; }
    const parsed = nativeInput.safeParse(req.body);
    if (req.get("X-Mobile-Client") !== "1" || req.get("X-Client-Type") !== "ios" || !parsed.success) {
      res.status(400).json({ message: "Invalid sign-in request." }); return;
    }
    try {
      const input = parsed.data;
      const transaction = await consumeAppleTransaction(getPool(), input.transactionId, "ios", digest(input.codeVerifier));
      if (!transaction) throw new Error("Expired transaction");
      const claims = await verifyAppleIdentity(input.identityToken, config.iosClientId, transaction.nonce);
      const codeExchange = await exchangeAppleCode(config, input.authorizationCode, "ios");
      const exchanged = await verifyAppleIdentity(
        codeExchange.idToken, config.iosClientId, transaction.nonce,
      );
      if (claims.sub !== exchanged.sub) throw new Error("Mismatched identity");
      const id = await resolveAppleAccount(getPool(), claims, input, transaction.role);
      const encryptedToken = encryptAppleRefreshToken(codeExchange.refreshToken);
      if (encryptedToken) {
        await getPool().query(`UPDATE users SET apple_refresh_token = $1 WHERE id = $2`, [encryptedToken, id]);
      }
      res.json(await session(req, id, "ios"));
    } catch (error) {
      req.log?.warn("Apple native sign-in rejected");
      const reason = error instanceof AppleAccountError ? error.reason : "failed";
      const messages = {
        existing_account: "Use your existing sign-in method. Apple sign-in cannot automatically link an existing account.",
        email_required: "Apple did not provide a verified email. Use email or Google sign-in, or authorize email access with Apple and try again.",
        unavailable: "This account is unavailable.",
        failed: "Apple sign-in expired or could not be verified. Please try again.",
      };
      res.status(401).json({ message: messages[reason] });
    }
  });
}
