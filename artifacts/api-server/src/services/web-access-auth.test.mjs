import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Real auth route branches and real tracking helper, synthetic accounts/DB/OAuth.
// No live sessions, real credentials, provider traffic or auth bypass.
const stubs = {
  "../db": `export const getPool = () => globalThis.__webAccess.database;`,
  "./index": `
    export const getUserById = async () => globalThis.__webAccess.account;
    export const getUserByEmail = getUserById;
    export const verifyPassword = async () => !globalThis.__webAccess.badPassword;
    export const isAuthenticated = (_q,_s,n) => n();
    export const createUser = getUserById, updateUserRole = getUserById,
      createGoogleUser = getUserById, setVerificationCode = getUserById,
      setGooglePasswordSetupCode = getUserById, setGoogleAccountPassword = getUserById,
      consumePasswordResetCode = getUserById, setPasswordAfterRecovery = getUserById,
      verifyEmailCode = getUserById, getRawUserById = getUserById, completeUserProfile = getUserById;
    export const getUserByGoogleId = async () => null;
    export const linkGoogleId = async () => { globalThis.__webAccess.linkedGoogle = true; return getUserById(); };
  `,
  "@workspace/db": `
    import {z} from "zod/v4";
    export const loginSchema = z.object({email:z.email(), password:z.string().min(1)});
    export const registerSchema = z.object({});
    export const hospitalCitySchema = z.string();
  `,
  "../email": `
    export const generateVerificationCode = () => "123456";
    export const sendPasswordResetEmail = async () => true;
    export const sendVerificationEmail = async () => true;
  `,
  "../storage": `export const storage = {};`,
  "passport-google-oauth20": `export class Strategy { constructor(_options, verify) {globalThis.__googleVerify = verify;} }`,
  "passport": `export default {
    use() {}, serializeUser() {}, deserializeUser() {}, initialize: () => (_q,_s,n) => n(),
    authenticate: (_name, _options, callback) => (req, res, next) => {
      if (callback) callback(null, {id:globalThis.__webAccess.account?.id, isNew:globalThis.__webAccess.isNew});
      else next();
    },
  };`,
};
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../auth/routes.ts", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "cjs",
  define: { "process.env.GOOGLE_CLIENT_ID": '"fixture"', "process.env.GOOGLE_CLIENT_SECRET": '"fixture"' },
  plugins: [{
    name: "synthetic-auth-io",
    setup(b) {
      b.onResolve({filter: /.*/}, args => args.path in stubs ? {path: args.path, namespace: "fixture"} : undefined);
      b.onLoad({filter: /.*/, namespace: "fixture"}, args => ({contents: stubs[args.path], loader: "js", resolveDir: fileURLToPath(new URL("../../", import.meta.url))}));
    },
  }],
});
const module = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url), module, module.exports,
);
const routes = new Map();
const app = { use() {} };
for (const method of ["get", "post", "patch"]) {
  app[method] = (path, ...handlers) => routes.set(`${method} ${path}`, handlers);
}
module.exports.registerAuthRoutes(app);
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(role = "care_seeker") {
  const f = {
    account: { id: "synthetic", role, isActive: true, email: "fixture@example.invalid", password: "synthetic",
      emailVerified: true, approvalStatus: "approved", hospitalName: "Fixture" },
    writes: [], trackingFailure: false, badPassword: false, sessionFailure: false, isNew: false,
    database: { async query(sql, values) {
      if (sql.includes("INSERT INTO account_access")) {
        f.writes.push(values);
        if (f.trackingFailure) throw new Error("synthetic tracking outage");
      }
      return {rows: [{setting_value:"false"}]};
    } },
  };
  globalThis.__webAccess = f;
  const req = {
    session: { userId: "synthetic", clientType: "web",
      save(callback) { callback(f.sessionFailure ? new Error("synthetic save failure") : null); },
      destroy(callback) { callback(); } },
    body: { email: "fixture@example.invalid", password: "synthetic" }, query: {},
    headers: { host: "fixture.invalid" }, protocol: "https",
    get: () => undefined,
  };
  const res = {
    code: 200, payload: null, location: null, locals: {},
    status(code) { this.code = code; return this; },
    json(payload) { this.payload = payload; return this; },
    redirect(url) { this.code = 302; this.location = url; return this; },
  };
  const invoke = async (method, path) => {
    const handlers = routes.get(`${method} ${path}`);
    async function run(index) {
      if (index >= handlers.length) return;
      let next;
      await handlers[index](req, res, () => { next = run(index + 1); });
      await next;
    }
    await run(0); await settle();
  };
  return {f, req, res, invoke};
}

for (const role of ["care_seeker", "provider", "admin"]) {
  for (const [method, path] of [
    ["post", "/api/auth/login"], ["get", "/api/auth/user"], ["get", "/api/auth/google/callback"],
  ]) {
    test(`${role}: ${path} records confirmed Web access without changing response or redirect`, async () => {
      const {f, res, invoke} = fixture(role);
      await invoke(method, path);
      assert.deepEqual(f.writes, [["synthetic", "web"]]);
      if (path.endsWith("callback")) {
        assert.equal(res.location, role === "provider" ? "/provider" : role === "care_seeker" ? "/user" : "/home");
      } else {
        assert.equal(res.code, 200);
        assert.equal(res.payload.id, "synthetic");
        assert.equal("firstAndroidAccessAt" in res.payload, false);
        assert.equal("latestAccessAt" in res.payload, false);
      }
    });
  }
}

test("failed password, missing/inactive account and failed session save never record", async () => {
  for (const change of [
    f => { f.badPassword = true; }, f => { f.account = null; },
    f => { f.account.isActive = false; }, f => { f.sessionFailure = true; },
  ]) {
    const {f, res, invoke} = fixture(); change(f);
    await invoke("post", "/api/auth/login");
    assert.ok(res.code >= 400); assert.deepEqual(f.writes, []);
  }
  for (const account of [null, {id:"synthetic", isActive:false}]) {
    const {f, res, invoke} = fixture(); f.account = account;
    await invoke("get", "/api/auth/user");
    assert.equal(res.code, 401); assert.deepEqual(f.writes, []);
  }
  const {f, res, invoke} = fixture(); f.sessionFailure = true;
  await invoke("get", "/api/auth/google/callback");
  assert.equal(res.location, "/login?error=session_failed"); assert.deepEqual(f.writes, []);
});

test("native Google browser handoff creates only a ticket, never Web access", async () => {
  const {f, req, res, invoke} = fixture();
  req.query.state = "mobile.synthetic";
  req.session.mobileGoogleOAuthState = req.query.state;
  req.session.mobileGoogleCodeChallenge = "a".repeat(43);
  await invoke("get", "/api/auth/google/callback");
  assert.match(res.location, /^perfusion-mobile:\/\/auth\/callback\?ticket=/);
  assert.deepEqual(f.writes, []);
});

test("restored native/unknown clients, provisional recovery and marked OAuth browsers are excluded", async () => {
  for (const patch of [
    { clientType: "android" }, { clientType: "ios" }, { clientType: undefined },
    { passwordRecoveryVerifiedAt: 0 }, { mobileGoogleOAuthState: "mobile.fixture" },
  ]) {
    const {f, req, res, invoke} = fixture(); Object.assign(req.session, patch);
    await invoke("get", "/api/auth/user");
    assert.equal(res.code, 200); assert.deepEqual(f.writes, []);
  }
  const {f, req, invoke} = fixture();
  req.session.passwordRecoveryVerifiedAt = 0;
  await invoke("get", "/api/auth/user"); assert.deepEqual(f.writes, []);
  delete req.session.passwordRecoveryVerifiedAt;
  await invoke("get", "/api/auth/user"); assert.deepEqual(f.writes, [["synthetic", "web"]]);
});

test("tracking outage leaves successful auth responses and redirects unchanged and later requests retry", async () => {
  for (const [method, path] of [["post", "/api/auth/login"], ["get", "/api/auth/user"], ["get", "/api/auth/google/callback"]]) {
    const {f, res, invoke} = fixture("provider"); f.trackingFailure = true;
    await invoke(method, path);
    assert.equal(res.code, path.endsWith("callback") ? 302 : 200);
    const payload = res.payload, location = res.location;
    f.trackingFailure = false;
    await invoke(method, path);
    assert.deepEqual(res.payload, payload); assert.equal(res.location, location);
    assert.deepEqual(f.writes, [["synthetic", "web"], ["synthetic", "web"]]);
  }
});

test("a slow tracking database does not delay successful auth responses or redirects", async () => {
  for (const [method, path] of [["post", "/api/auth/login"], ["get", "/api/auth/user"], ["get", "/api/auth/google/callback"]]) {
    const {f, res, invoke} = fixture();
    const original = f.database.query;
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    f.database.query = async (sql, values) => {
      if (sql.includes("INSERT INTO account_access")) await pending;
      return original(sql, values);
    };
    await invoke(method, path);
    assert.equal(res.code, path.endsWith("callback") ? 302 : 200);
    assert.deepEqual(f.writes, []);
    release(); await settle();
    assert.deepEqual(f.writes, [["synthetic", "web"]]);
  }
});

test("Google email matching never silently links a new Apple account; old linking remains unchanged", async () => {
  const {f} = fixture();
  f.account.appleSubject = "synthetic-apple";
  const profile = { id: "google-new", emails: [{value: f.account.email}], _json: {email_verified: true} };
  let result;
  await globalThis.__googleVerify({}, "", "", profile, (error, user) => { result = {error, user}; });
  assert.ok(result.error); assert.equal(result.user, undefined); assert.equal(f.linkedGoogle, undefined);
  delete f.account.appleSubject;
  await globalThis.__googleVerify({}, "", "", profile, (error, user) => { result = {error, user}; });
  assert.equal(result.error, null); assert.equal(result.user.id, f.account.id);
  assert.equal(f.linkedGoogle, true);
});
