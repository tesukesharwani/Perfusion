import { createCipheriv, createDecipheriv, createHash, createPrivateKey, randomBytes } from "node:crypto";
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import type { Pool } from "pg";

export const appleIssuer = "https://appleid.apple.com";
const appleKeys = createRemoteJWKSet(new URL(`${appleIssuer}/auth/keys`), {
  timeoutDuration: 5_000, cooldownDuration: 30_000,
});
export const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
export const random = () => randomBytes(32).toString("hex");
export const transactionPattern = /^[a-f0-9]{64}$/;
export const challengePattern = /^[A-Za-z0-9_-]{43}$/;

export interface AppleConfig {
  teamId: string; keyId: string; privateKey: string;
  iosClientId: string; serviceId?: string; redirectUri?: string;
}

// Fail closed without affecting pre-existing authentication methods.
export function appleConfig(env = process.env): AppleConfig | null {
  const { APPLE_TEAM_ID: teamId, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: rawKey,
    APPLE_IOS_CLIENT_ID: iosClientId, APPLE_SERVICE_ID: serviceId,
    APPLE_REDIRECT_URI: redirectUri } = env;
  if (!teamId || !/^[A-Z0-9]{10}$/.test(teamId)) return null;
  if (!keyId || !/^[A-Z0-9]{10}$/.test(keyId)) return null;
  if (!rawKey || !iosClientId || iosClientId !== "com.perfusion.workspace") return null;
  const privateKey = rawKey.replace(/\\n/g, "\n");
  if (!privateKey.includes("-----BEGIN PRIVATE KEY-----")) return null;
  try {
    const key = createPrivateKey(privateKey);
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
    if (redirectUri) {
      const url = new URL(redirectUri);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
          url.pathname !== "/api/auth/apple/callback" ||
          url.hostname === "localhost" || url.hostname.endsWith(".replit.dev")) return null;
    }
    if (serviceId && (!/^[A-Za-z0-9.-]{3,255}$/.test(serviceId) || serviceId === iosClientId)) return null;
    return { teamId, keyId, privateKey, iosClientId, serviceId, redirectUri };
  } catch { return null; }
}

export async function verifyAppleIdentity(token: string, audience: string, nonce: string,
  key: JWTVerifyGetKey = appleKeys) {
  const { payload } = await jwtVerify(token, key, {
    algorithms: ["RS256"], issuer: appleIssuer, audience,
    requiredClaims: ["sub", "iat", "exp", "nonce"], maxTokenAge: "10m",
  });
  if (typeof payload.sub !== "string" || !payload.sub.length || payload.sub.length > 255 ||
      payload.nonce !== nonce) throw new Error("Invalid Apple identity");
  return payload;
}

async function buildAppleClientSecret(config: AppleConfig, clientId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: config.keyId })
    .setIssuer(config.teamId).setAudience(appleIssuer).setSubject(clientId)
    .setIssuedAt().setExpirationTime("5m")
    .sign(await importPKCS8(config.privateKey, "ES256"));
}

export async function exchangeAppleCode(
  config: AppleConfig,
  code: string,
  platform: "web" | "ios",
): Promise<{ idToken: string; refreshToken?: string }> {
  const clientId = platform === "ios" ? config.iosClientId : config.serviceId!;
  const secret = await buildAppleClientSecret(config, clientId);
  const body = new URLSearchParams({
    client_id: clientId, client_secret: secret, code, grant_type: "authorization_code",
  });
  if (platform === "web") body.set("redirect_uri", config.redirectUri!);
  const response = await fetch(`${appleIssuer}/auth/token`, {
    method: "POST", body, signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Apple code rejected");
  const data = await response.json() as { id_token?: unknown; refresh_token?: unknown };
  if (typeof data.id_token !== "string" || data.id_token.length > 16_384) throw new Error("Invalid Apple response");
  const refreshToken = typeof data.refresh_token === "string" && data.refresh_token.length > 0 && data.refresh_token.length <= 2048
    ? data.refresh_token
    : undefined;
  return { idToken: data.id_token, refreshToken };
}

function appleTokenCipherKey(secret = process.env.SESSION_SECRET || ""): Buffer | null {
  if (!secret || secret.length < 16) return null;
  return createHash("sha256").update(`apple-refresh-token:v1:${secret}`).digest();
}

export function encryptAppleRefreshToken(token: string | undefined): string | null {
  if (!token) return null;
  const key = appleTokenCipherKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptAppleRefreshToken(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const key = appleTokenCipherKey();
  if (!key) return null;
  const parts = stored.split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const ciphertext = Buffer.from(parts[2], "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export async function revokeAppleToken(storedEncryptedToken: string | null | undefined): Promise<boolean> {
  const config = appleConfig();
  const refreshToken = decryptAppleRefreshToken(storedEncryptedToken);
  if (!config || !refreshToken) return false;
  const clientIds = [config.iosClientId, ...(config.serviceId ? [config.serviceId] : [])];
  for (const clientId of clientIds) {
    try {
      const secret = await buildAppleClientSecret(config, clientId);
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        token: refreshToken,
        token_type_hint: "refresh_token",
      });
      const res = await fetch(`${appleIssuer}/auth/revoke`, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return true;
    } catch {
      // Try fallback client ID if applicable.
    }
  }
  return false;
}

export interface AppleTransaction {
  platform: "web" | "ios"; nonce: string; binding: string;
  role?: "care_seeker" | "provider";
}
type Database = Pick<Pool, "query">;
export async function createAppleTransaction(database: Database, data: AppleTransaction) {
  const id = random();
  await database.query(
    `INSERT INTO sessions (sid, sess, expire) VALUES ($1, $2::json, $3)`,
    [`apple-auth-${digest(id)}`, JSON.stringify(data), new Date(Date.now() + 5 * 60_000)],
  );
  return id;
}
export async function consumeAppleTransaction(database: Database, id: string,
  platform: AppleTransaction["platform"], binding: string): Promise<AppleTransaction | null> {
  if (!transactionPattern.test(id)) return null;
  const { rows } = await database.query(
    `DELETE FROM sessions WHERE sid = $1 AND expire > NOW()
       AND sess->>'platform' = $2 AND sess->>'binding' = $3 RETURNING sess`,
    [`apple-auth-${digest(id)}`, platform, binding],
  );
  return rows[0]?.sess ?? null;
}

// Bounded in-memory IP throttle supplements durable, single-use transactions.
// It is per worker, not a global distributed rate limiter.
const limits = new Map<string, { count: number; until: number }>();
export function allowAppleAttempt(ip: string, now = Date.now()) {
  for (const [key, value] of limits) if (value.until <= now) limits.delete(key);
  const current = limits.get(ip);
  if (current) return ++current.count <= 30;
  if (limits.size >= 2_000) return false;
  limits.set(ip, { count: 1, until: now + 15 * 60_000 });
  return true;
}
