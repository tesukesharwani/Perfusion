import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { generateKeyPairSync } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import express from "express";
import expressSession from "express-session";

// Production logic, synthetic identities/DB/Apple network; never touch live accounts.
const result = await build({
  stdin: {
    contents: `export * from "./apple-security"; export * from "./apple-identity"; export * from "./apple-routes"; export {captureClientIdentity} from "../services/client-policy";`,
    resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts",
  },
  bundle: true, write: false, platform: "node", format: "esm",
  plugins: [{
    name: "isolate-apple-io",
    setup(b) {
      b.onResolve({ filter: /^(..\/db|.\/index|..\/services\/mobile-access)$/ }, a => ({ path: a.path, namespace: "fixture" }));
      b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({
        contents: a.path === "../db" ? "export const getPool=()=>globalThis.__apple.database;"
          : a.path === "./index" ? "export const getUserById=async id=>globalThis.__apple.users.get(id);"
            : "export const recordConfirmedWebAccess=async (_d,req)=>{globalThis.__apple.tracking.push(req.session.clientType)};",
      }));
    },
  }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
const keys = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...await exportJWK(keys.publicKey), kid: "test-key", alg: "RS256" };
const resolver = createLocalJWKSet({ keys: [jwk] });
async function token(claims = {}, options = {}) {
  return new SignJWT({ sub: "subject", nonce: "nonce", email: "relay@privaterelay.appleid.com", email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(options.issuer ?? api.appleIssuer).setAudience(options.audience ?? "com.perfusion.workspace")
    .setIssuedAt().setExpirationTime(options.exp ?? "5m").sign(options.key ?? keys.privateKey);
}

test("Apple verifier checks real signatures, issuer, platform audience, expiry and nonce", async () => {
  const jwt = await token();
  assert.equal((await api.verifyAppleIdentity(jwt, "com.perfusion.workspace", "nonce", resolver)).sub, "subject");
  const wrongKeys = await generateKeyPair("RS256");
  for (const bad of [
    await token({}, { issuer: "https://attacker.invalid" }),
    await token({}, { audience: "different.service" }),
    await token({}, { exp: "-1s" }),
    await token({}, { key: wrongKeys.privateKey }),
    await token({ nonce: "other" }), await token({ sub: "" }), "malformed",
  ]) await assert.rejects(api.verifyAppleIdentity(bad, "com.perfusion.workspace", "nonce", resolver));
  const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from('{"sub":"subject"}').toString("base64url")}.`;
  await assert.rejects(api.verifyAppleIdentity(unsigned, "com.perfusion.workspace", "nonce", resolver));
});

const privateKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey
  .export({ type: "pkcs8", format: "pem" });
const configEnv = {
  APPLE_TEAM_ID: "ABCDEFGHIJ", APPLE_KEY_ID: "KLMNOPQRST", APPLE_PRIVATE_KEY: privateKey,
  APPLE_IOS_CLIENT_ID: "com.perfusion.workspace", APPLE_SERVICE_ID: "test.fixture.service",
  APPLE_REDIRECT_URI: "https://fixture.invalid/api/auth/apple/callback",
};
test("configuration is fail-closed and never derives redirects from a request host", () => {
  assert.equal(api.appleConfig({}), null);
  assert.ok(api.appleConfig(configEnv));
  for (const values of [
    { APPLE_IOS_CLIENT_ID: "changed.bundle" }, { APPLE_PRIVATE_KEY: "invalid" },
    { APPLE_REDIRECT_URI: "http://fixture.invalid/api/auth/apple/callback" },
    { APPLE_REDIRECT_URI: "https://preview.replit.dev/api/auth/apple/callback" },
    { APPLE_REDIRECT_URI: "https://fixture.invalid/other" },
  ]) assert.equal(api.appleConfig({ ...configEnv, ...values }), null);
});

function fixture() {
  let sequence = 0;
  const f = {
    transactions: new Map(), users: new Map(), tracking: [], inserts: 0,
    database: { async query(sql, args) {
      if (sql.includes("INSERT INTO sessions")) {
        f.transactions.set(args[0], { data: JSON.parse(args[1]), expire: args[2] }); return { rows: [] };
      }
      if (sql.includes("DELETE FROM sessions")) {
        const entry = f.transactions.get(args[0]);
        if (!entry || entry.expire <= new Date() || entry.data.platform !== args[1] || entry.data.binding !== args[2]) return { rows: [] };
        f.transactions.delete(args[0]); return { rows: [{ sess: entry.data }] };
      }
      if (sql.includes("WHERE apple_subject")) {
        const user = [...f.users.values()].find(u => u.appleSubject === args[0]);
        return { rows: user ? [{ id: user.id, is_active: user.isActive }] : [] };
      }
      if (sql.includes("WHERE lower(email)")) {
        return { rows: [...f.users.values()].some(u => u.email.toLowerCase() === args[0]) ? [{}] : [] };
      }
      if (sql.includes("INSERT INTO users")) {
        // Yield to force concurrent callers through the same creation window.
        await Promise.resolve();
        if ([...f.users.values()].some(u => u.email === args[0] || u.appleSubject === args[1])) return { rows: [] };
        const id = `synthetic-${++sequence}`; f.inserts++;
        f.users.set(id, { id, email: args[0], appleSubject: args[1], firstName: args[2], lastName: args[3],
          role: args[4], isActive: true, emailVerified: true, approvalStatus: "pending", hospitalName: null });
        return { rows: [{ id }] };
      }
      throw new Error("Unexpected fixture SQL");
    } },
  };
  globalThis.__apple = f;
  return f;
}
test("transactions require binding and platform, expire and consume atomically once", async () => {
  const f = fixture();
  const id = await api.createAppleTransaction(f.database, { platform: "ios", binding: "pkce", nonce: "nonce" });
  assert.equal(await api.consumeAppleTransaction(f.database, id, "web", "pkce"), null);
  assert.equal(await api.consumeAppleTransaction(f.database, id, "ios", "wrong"), null);
  const results = await Promise.all([0, 1].map(() => api.consumeAppleTransaction(f.database, id, "ios", "pkce")));
  assert.equal(results.filter(Boolean).length, 1);
  const expired = await api.createAppleTransaction(f.database, { platform: "web", binding: "cookie", nonce: "nonce" });
  f.transactions.get(`apple-auth-${api.digest(expired)}`).expire = new Date(0);
  assert.equal(await api.consumeAppleTransaction(f.database, expired, "web", "cookie"), null);
});
test("new relay identity, missing subsequent claims, email collisions and concurrent creation", async () => {
  const f = fixture();
  const claims = { sub: "apple-one", email: "relay@privaterelay.appleid.com", email_verified: "true" };
  const ids = await Promise.all([0, 1].map(() => api.resolveAppleAccount(f.database, claims, { firstName: "Saved" }, "provider")));
  assert.equal(ids[0], ids[1]); assert.equal(f.inserts, 1);
  const before = JSON.stringify(f.users.get(ids[0]));
  assert.equal(await api.resolveAppleAccount(f.database, { sub: "apple-one" }, {}), ids[0]);
  assert.equal(JSON.stringify(f.users.get(ids[0])), before);
  await assert.rejects(api.resolveAppleAccount(f.database, { ...claims, sub: "other" }, {}), { reason: "existing_account" });
  for (const claims of [{ sub: "missing" }, { sub: "unverified", email: "a@example.invalid", email_verified: false }]) {
    await assert.rejects(api.resolveAppleAccount(f.database, claims, {}), { reason: "email_required" });
  }
  f.users.get(ids[0]).isActive = false;
  await assert.rejects(api.resolveAppleAccount(f.database, claims, {}), { reason: "unavailable" });
});
test("existing unlinked account is never merged or duplicated and role cannot be elevated", async () => {
  const f = fixture();
  f.users.set("old", { id: "old", email: "Existing@Example.invalid", isActive: true, role: "provider" });
  await assert.rejects(api.resolveAppleAccount(f.database, {
    sub: "new", email: "existing@example.invalid", email_verified: true,
  }, {}, "care_seeker"), { reason: "existing_account" });
  assert.equal(f.users.size, 1); assert.equal(f.users.get("old").appleSubject, undefined);
});

function routes(env = configEnv) {
  for (const key of Object.keys(configEnv)) delete process.env[key];
  Object.assign(process.env, env);
  const f = fixture();
  const map = new Map();
  const app = {};
  for (const method of ["get", "post"]) app[method] = (path, handler) => map.set(`${method} ${path}`, handler);
  api.registerAppleRoutes(app, { requiresAgreement: async () => true, mobileUser: async (_r, u) => u });
  const req = {
    ip: `fixture-${Math.random()}`, query: {}, body: {}, headers: { host: "attacker.invalid" },
    get(name) { return this.headers[name.toLowerCase()]; },
    session: { clientType: "web", passwordRecoveryVerifiedAt: 123,
      regenerate(cb) {
        req.session = { save(done) { done(); } };
        req.regenerated = true; cb();
      },
      save(cb) { cb(); },
    },
    log: { warn() {} },
  };
  const res = {
    code: 200, cookies: [],
    set() { return this; }, status(n) { this.code = n; return this; },
    json(body) { this.body = body; return this; },
    redirect(code, location) { this.code = typeof code === "number" ? code : 302; this.location = location ?? code; },
    cookie(name, value, options) { this.cookies.push({ name, value, options }); },
    clearCookie() {},
  };
  return { f, req, res, run: (method, path) => map.get(`${method} /api/auth/apple${path}`)(req, res) };
}

test("unconfigured environment hides Apple and rejects native requests without changing the session", async () => {
  const { req, res, run } = routes({});
  await run("get", "/availability"); assert.deepEqual(res.body, { web: false, ios: false, android: false, webStartUrl: null });
  await run("post", "/native-challenge"); assert.equal(res.code, 503); assert.equal(req.regenerated, undefined);
});
test("web start uses trusted origin, secure separate cookie and rejects role injection", async () => {
  const { req, res, run } = routes();
  req.query.role = "admin";
  await run("get", ""); assert.match(res.location, /^https:\/\/fixture.invalid\/login/);
  req.query.role = "provider";
  await run("get", "");
  const url = new URL(res.location);
  assert.equal(url.origin, api.appleIssuer);
  assert.equal(url.searchParams.get("redirect_uri"), configEnv.APPLE_REDIRECT_URI);
  assert.deepEqual(res.cookies[0].options, { httpOnly: true, secure: true, sameSite: "none", path: "/", maxAge: 300000 });
});
test("cross-site cancellation requires binding; replay, missing cookie and malformed callbacks do not sign in", async () => {
  const { f, req, res, run } = routes();
  await run("get", "");
  const state = new URL(res.location).searchParams.get("state");
  req.body = { state, error: "user_cancelled_authorize" };
  await run("post", "/callback"); assert.match(res.location, /apple_failed/);
  assert.equal(f.transactions.size, 1);
  req.headers.cookie = `${res.cookies[0].name}=${res.cookies[0].value}`;
  await run("post", "/callback");
  assert.equal(res.location, "https://fixture.invalid/login");
  assert.equal(req.regenerated, undefined); assert.equal(f.transactions.size, 0);
  await run("post", "/callback"); assert.match(res.location, /apple_failed/);
  req.body = { state: ["invalid"] };
  await run("post", "/callback"); assert.match(res.location, /apple_failed/);
});

test("profile, approval, agreement and existing role destinations remain ordered", () => {
  assert.equal(api.appleDestination({ role: "provider", hospitalName: null, approvalStatus: "pending" }, false, "provider"),
    "/complete-profile?role=provider");
  for (const approvalStatus of ["pending", "rejected"]) assert.equal(api.appleDestination({
    role: "provider", hospitalName: "Clinic", approvalStatus,
  }, false), "/pending-approval");
  assert.equal(api.appleDestination({ role: "provider", hospitalName: "Clinic", approvalStatus: "approved" }, true), "/agreement");
  assert.equal(api.appleDestination({ role: "care_seeker", hospitalName: "Hospital", approvalStatus: "approved" }, false), "/user");
  assert.equal(api.appleDestination({ role: "admin" }, false), "/admin");
});

test("native challenge rejects Android, accepts iOS PKCE and does not authenticate", async () => {
  const { req, res, run } = routes();
  req.body = { codeChallenge: api.digest("v".repeat(64)), role: "provider" };
  req.headers["x-mobile-client"] = "1"; req.headers["x-client-type"] = "android";
  await run("post", "/native-challenge"); assert.equal(res.code, 400);
  req.headers["x-client-type"] = "ios"; res.code = 200;
  await run("post", "/native-challenge"); assert.equal(res.code, 200);
  assert.match(res.body.nonce, /^[a-f0-9]{64}$/);
  assert.match(res.body.transactionId, /^[a-f0-9]{64}$/);
  assert.equal(req.regenerated, undefined);
});

test("native success validates both Apple tokens, rotates session, retains saved identity and blocks replay", async () => {
  const { f, req, res, run } = routes();
  req.headers["x-mobile-client"] = "1"; req.headers["x-client-type"] = "ios";
  const verifier = "v".repeat(64);
  req.body = { codeChallenge: api.digest(verifier), role: "provider" };
  await run("post", "/native-challenge");
  const challenge = res.body;
  const jwt = await token({ nonce: challenge.nonce });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url) === `${api.appleIssuer}/auth/keys`) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    assert.equal(String(url), `${api.appleIssuer}/auth/token`);
    assert.equal(options.body.get("client_id"), "com.perfusion.workspace");
    assert.equal(options.body.has("redirect_uri"), false);
    return new Response(JSON.stringify({ id_token: jwt }), { status: 200 });
  };
  try {
    req.body = { transactionId: challenge.transactionId, codeVerifier: verifier, identityToken: jwt,
      authorizationCode: "fixture-code", firstName: "Fixture" };
    await run("post", "/native");
    assert.equal(res.code, 200); assert.equal(req.regenerated, true);
    assert.equal(req.session.clientType, "ios");
    assert.equal(req.session.passwordRecoveryVerifiedAt, undefined);
    assert.equal(res.body.needsProfile, true); assert.equal(res.body.role, "provider");
    assert.equal(f.tracking.length, 0);
    await run("post", "/native"); assert.equal(res.code, 401); assert.equal(f.inserts, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("web form POST success needs no normal session cookie and uses existing gates and Web tracking", async () => {
  const { f, req, res, run } = routes();
  req.query.role = "provider";
  await run("get", "");
  const state = new URL(res.location).searchParams.get("state");
  const transaction = f.transactions.get(`apple-auth-${api.digest(state)}`).data;
  const jwt = await token({ nonce: transaction.nonce }, { audience: configEnv.APPLE_SERVICE_ID });
  req.headers.cookie = `${res.cookies[0].name}=${res.cookies[0].value}`;
  req.body = { state, code: "fixture-code", user: JSON.stringify({ name: { firstName: "First" }, email: "untrusted@example.invalid" }) };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith("/auth/keys")) return new Response(JSON.stringify({ keys: [jwk] }));
    assert.equal(options.body.get("redirect_uri"), configEnv.APPLE_REDIRECT_URI);
    assert.equal(options.body.get("client_id"), configEnv.APPLE_SERVICE_ID);
    return new Response(JSON.stringify({ id_token: jwt }));
  };
  try {
    await run("post", "/callback");
    assert.equal(res.code, 303);
    assert.equal(res.location, "https://fixture.invalid/complete-profile?role=provider");
    assert.equal(req.regenerated, true); assert.equal(req.session.clientType, "web");
    assert.deepEqual(f.tracking, ["web"]);
    const account = f.users.get(req.session.userId);
    assert.equal(account.email, "relay@privaterelay.appleid.com");
    assert.equal(account.firstName, "First");
    await run("post", "/callback");
    assert.match(res.location, /apple_failed/); assert.equal(f.inserts, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("native wrong PKCE or malformed submission cannot consume or authenticate", async () => {
  const { f, req, res, run } = routes();
  req.headers["x-mobile-client"] = "1"; req.headers["x-client-type"] = "ios";
  const verifier = "v".repeat(64);
  req.body = { codeChallenge: api.digest(verifier) };
  await run("post", "/native-challenge");
  const { transactionId } = res.body;
  req.body = { transactionId, codeVerifier: "wrong".repeat(12), identityToken: "invalid", authorizationCode: "invalid" };
  await run("post", "/native"); assert.equal(res.code, 401);
  assert.equal(f.transactions.size, 1); assert.equal(req.regenerated, undefined);
  req.body.platform = "ios";
  await run("post", "/native"); assert.equal(res.code, 400);
  assert.equal(req.regenerated, undefined);
});

test("bounded Apple throttling eventually rejects repeated attempts", () => {
  const ip = "synthetic-throttle";
  for (let i = 0; i < 30; i++) assert.equal(api.allowAppleAttempt(ip, 1000), true);
  assert.equal(api.allowAppleAttempt(ip, 1000), false);
  assert.equal(api.allowAppleAttempt(ip, 1_000_000), true);
});

test("rejected form POST never replaces an absent Lax login cookie with an anonymous session", async () => {
  for (const key of Object.keys(configEnv)) delete process.env[key];
  Object.assign(process.env, configEnv);
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(expressSession({
    secret: "synthetic-test-not-a-deployment-secret", resave: true, rolling: true,
    saveUninitialized: false, cookie: { sameSite: "lax" },
  }));
  app.use(api.captureClientIdentity);
  api.registerAppleRoutes(app, { requiresAgreement: async () => false, mobileUser: async (_r, u) => u });
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/apple/callback`, {
      method: "POST", redirect: "manual",
      body: new URLSearchParams({ state: "a".repeat(64), error: "user_cancelled_authorize" }),
    });
    assert.equal(response.status, 303);
    assert.equal((response.headers.get("set-cookie") ?? "").includes("connect.sid="), false);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
