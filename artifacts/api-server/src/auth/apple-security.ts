import { createHash, createPrivateKey, randomBytes } from "node:crypto";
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

// Fail closed without affecting the pre-existing authentication methods.
export function appleConfig(env = process.env): AppleConfig | null {
  // TEMPORARY: static status labels only; never log values or caught errors.
  const reject = (reason: string): null => {
    console.warn(`[apple-config-diagnostic] ${reason}`);
    return null;
  };
  const { APPLE_TEAM_ID: teamId, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: rawKey,
    APPLE_IOS_CLIENT_ID: iosClientId, APPLE_SERVICE_ID: serviceId,
    APPLE_REDIRECT_URI: redirectUri } = env;
  if (!teamId) return reject("APPLE_TEAM_ID: missing");
  if (!/^[A-Z0-9]{10}$/.test(teamId)) return reject("APPLE_TEAM_ID: invalid format");
  if (!keyId) return reject("APPLE_KEY_ID: missing");
  if (!/^[A-Z0-9]{10}$/.test(keyId)) return reject("APPLE_KEY_ID: invalid format");
  if (!rawKey) return reject("APPLE_PRIVATE_KEY: missing");
  if (!iosClientId) return reject("APPLE_IOS_CLIENT_ID: missing");
  if (iosClientId !== "com.perfusion.workspace") return reject("APPLE_IOS_CLIENT_ID: client ID mismatch");
  const privateKey = rawKey.replace(/\\n/g, "\n");
  if (!privateKey.includes("-----BEGIN PRIVATE KEY-----")) return reject("APPLE_PRIVATE_KEY: invalid PEM format");
  let failureCategory = "APPLE_PRIVATE_KEY: parsing failed";
  try {
    const key = createPrivateKey(privateKey);
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return reject("APPLE_PRIVATE_KEY: incorrect key type or curve");
    if (redirectUri) {
      failureCategory = "APPLE_REDIRECT_URI: invalid URL";
      const url = new URL(redirectUri);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
          url.pathname !== "/api/auth/apple/callback" ||
          url.hostname === "localhost" || url.hostname.endsWith(".replit.dev")) return reject("APPLE_REDIRECT_URI: invalid callback configuration");
    }
    if (serviceId && (!/^[A-Za-z0-9.-]{3,255}$/.test(serviceId) || serviceId === iosClientId)) return reject("APPLE_SERVICE_ID: invalid or matches iOS client ID");
    if (!serviceId) console.warn("[apple-config-diagnostic] APPLE_SERVICE_ID: missing; web sign-in disabled");
    if (!redirectUri) console.warn("[apple-config-diagnostic] APPLE_REDIRECT_URI: missing; web sign-in disabled");
    return { teamId, keyId, privateKey, iosClientId, serviceId, redirectUri };
  } catch { return reject(failureCategory); }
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

export async function exchangeAppleCode(config: AppleConfig, code: string, platform: "web" | "ios") {
  const clientId = platform === "ios" ? config.iosClientId : config.serviceId!;
  const secret = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: config.keyId })
    .setIssuer(config.teamId).setAudience(appleIssuer).setSubject(clientId)
    .setIssuedAt().setExpirationTime("5m")
    .sign(await importPKCS8(config.privateKey, "ES256"));
  const body = new URLSearchParams({
    client_id: clientId, client_secret: secret, code, grant_type: "authorization_code",
  });
  if (platform === "web") body.set("redirect_uri", config.redirectUri!);
  const response = await fetch(`${appleIssuer}/auth/token`, {
    method: "POST", body, signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Apple code rejected");
  const data = await response.json() as { id_token?: unknown };
  if (typeof data.id_token !== "string" || data.id_token.length > 16_384) throw new Error("Invalid Apple response");
  // Do not persist authorization codes, access tokens or refresh tokens.
  return data.id_token;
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
