import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

// Execute the real AuthContext methods with synthetic native IO. No credentials,
// application server, React navigation, notification permissions, or real users.
const stubs = {
  "react": `
    export const createContext = () => ({ Provider: "provider" });
    export const useContext = () => null;
    export const useRef = current => ({current});
    export const useState = initial => [initial, value => {
      if (value && typeof value === "object" && "id" in value) globalThis.__accessFixture.published = value;
    }];
    export const useEffect = () => {};
    export default { createElement: (type, props) => ({type, props}) };
  `,
  "react-native": `
    export const Platform = { get OS() { return globalThis.__accessFixture.platform; } };
    export const AppState = {addEventListener: () => ({remove() {}})};
  `,
  "@tanstack/react-query": `export const useQueryClient = () => ({});`,
  "@/hooks/useApi": `
    export const apiFetch = (path, options) => globalThis.__accessFixture.fetch(path, options);
    export const getBaseUrl = () => "https://fixture.invalid";
    export const getStoredCookie = async () => globalThis.__accessFixture.cookieRead
      ? globalThis.__accessFixture.cookieRead() : "connect.sid=synthetic";
    export const storeCookie = async () => globalThis.__accessFixture.cookieWrite?.();
    export const clearCookie = async () => {};
  `,
  "@/lib/request-timeout": `export const fetchWithTimeout = (url, options) => globalThis.__accessFixture.fetch(new URL(url).pathname, options);`,
  "@/lib/session-events": `export const onSessionUnauthorized = () => () => {};`,
  "@/lib/query-session": `export const clearSessionQueries = () => {};`,
  "@/lib/ios-login-diagnostics": `export const loginDiagnostic = () => {}; export const skipLoginDiagnosticStep = () => false;`,
  "@/lib/native-calls": `export const deregisterNativeCallToken = async () => {};`,
  "@/lib/push-device": `export const getPushDeviceId = async () => {throw new Error("push must not be required");};`,
  "expo-notifications": `export const getPermissionsAsync = async () => ({status:"denied"}); export const requestPermissionsAsync = getPermissionsAsync; export const getExpoPushTokenAsync = async () => {throw new Error("disabled");};`,
  "expo-web-browser": `export const maybeCompleteAuthSession = () => {}; export const openAuthSessionAsync = async () => ({type:"success",url:"perfusion-mobile://auth/callback?ticket=fixture"});`,
  "expo-linking": `export const parse = () => ({scheme:"perfusion-mobile",hostname:"auth",path:"callback",queryParams:{ticket:"a".repeat(64)}});`,
  "expo-crypto": `export const randomUUID = () => "a".repeat(32); export const digestStringAsync = async () => "synthetic"; export const CryptoDigestAlgorithm = {SHA256:"sha256"}; export const CryptoEncoding = {BASE64:"base64"};`,
  "@workspace/api-client-react": `export const acknowledgeMobileAccess = async options => {
    const f = globalThis.__accessFixture;
    f.acknowledgments.push({account: f.published?.id, platform: options.headers.get("X-Client-Type")});
    if (f.ackFailure) throw new Error("offline");
  };`,
};
const bundled = await build({
  entryPoints: [fileURLToPath(new URL("../contexts/AuthContext.tsx", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "esm", jsx: "transform",
  plugins: [{
    name: "synthetic-native-io",
    setup(b) {
      b.onResolve({filter: /.*/}, args => args.path in stubs ? {path: args.path, namespace: "fixture"} : undefined);
      b.onLoad({filter: /.*/, namespace: "fixture"}, args => ({contents: stubs[args.path], loader: "js"}));
    },
  }],
});
const { AuthProvider } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const settle = () => new Promise(resolve => setImmediate(resolve));
const account = { id: "fixture-seeker", email: "fixture@example.invalid", role: "care_seeker", isActive: true, emailVerified: false, approvalStatus: "pending" };
function fixture(platform = "android") {
  const f = {
    platform, acknowledgments: [], requests: [], published: null, ackFailure: false, failPath: null, account,
    async fetch(path) {
      this.requests.push(path);
      if (path === this.failPath) return new Response('{"message":"Rejected"}', { status: 401 });
      const payload = path === "/api/profile/callback-devices" ? [] :
        path.endsWith("/change") || path.endsWith("/continue") ? {message:"ok"} : this.account;
      return new Response(JSON.stringify(payload), {status: 200, headers: {"set-cookie":"connect.sid=synthetic; HttpOnly"}});
    },
  };
  globalThis.__accessFixture = f;
  return { f, auth: AuthProvider({children: null}).props.value };
}

for (const method of ["password", "google", "registration", "restoration"]) {
  test(`${method} publishes a setup-pending account before native acknowledgment`, async () => {
    const {f, auth} = fixture();
    if (method === "password") await auth.login("fixture@example.invalid", "synthetic");
    if (method === "google") await auth.loginWithGoogle();
    if (method === "registration") await auth.register({});
    if (method === "restoration") await auth.refreshUser();
    await settle();
    assert.equal(f.published.id, account.id);
    assert.deepEqual(f.acknowledgments, [{account: account.id, platform: "android"}]);
    assert.equal(f.requests.includes("/api/profile/callback-devices"), false);
  });
}

for (const role of ["provider", "admin"]) {
  for (const platform of ["android", "ios"]) {
    for (const method of ["login", "refreshUser"]) {
    test(`${platform} ${role} ${method} acknowledges without push/callback dependencies`, async () => {
      const { f, auth } = fixture(platform);
      f.account = { ...account, role };
      if (method === "login") await auth.login("fixture@example.invalid", "synthetic");
      else await auth.refreshUser();
      await settle();
      assert.deepEqual(f.acknowledgments, [{ account: account.id, platform }]);
      assert.equal(f.requests.includes("/api/profile/callback-devices"), false);
    });
    }
  }
}

for (const method of ["changePasswordAfterRecovery", "finishPasswordReset"]) {
  test(`recovery verification alone does not count; ${method} acknowledges the established account`, async () => {
    const {f, auth} = fixture("ios");
    await auth.verifyPasswordReset("fixture@example.invalid", "123456");
    await auth.refreshUser(); await settle();
    assert.equal(f.acknowledgments.length, 0);
    await auth[method]("synthetic-password"); await settle();
    assert.deepEqual(f.acknowledgments, [{account: account.id, platform: "ios"}]);
  });
}

test("failed login, registration and Google exchange never publish or acknowledge", async () => {
  for (const [path, invoke] of [
    ["/api/auth/login", auth => auth.login("fixture@example.invalid", "synthetic")],
    ["/api/auth/register", auth => auth.register({})],
    ["/api/auth/google/mobile/exchange", auth => auth.loginWithGoogle()],
    ["/api/auth/password-reset/verify", auth => auth.verifyPasswordReset("fixture@example.invalid", "123456")],
  ]) {
    const {f, auth} = fixture(); f.failPath = path;
    await assert.rejects(invoke(auth));
    await settle(); assert.equal(f.published, null); assert.equal(f.acknowledgments.length, 0);
  }
});

test("failed recovery completion remains excluded and failed restore never counts", async () => {
  for (const [path, method] of [
    ["/api/auth/password-reset/change", "changePasswordAfterRecovery"],
    ["/api/auth/password-reset/continue", "finishPasswordReset"],
  ]) {
    const {f, auth} = fixture();
    await auth.verifyPasswordReset("fixture@example.invalid", "123456");
    f.failPath = path; await assert.rejects(auth[method]("synthetic"));
    await auth.refreshUser(); await settle(); assert.equal(f.acknowledgments.length, 0);
  }
  const {f, auth} = fixture(); f.failPath = "/api/auth/user";
  await auth.refreshUser(); await settle(); assert.equal(f.acknowledgments.length, 0);
});

test("browser preview does not acknowledge and optional tracking failures never block login", async () => {
  const preview = fixture("web");
  await preview.auth.login("fixture@example.invalid", "synthetic");
  await settle(); assert.equal(preview.f.acknowledgments.length, 0);
  const {f, auth} = fixture(); f.ackFailure = true;
  assert.equal((await auth.login("fixture@example.invalid", "synthetic")).id, account.id);
  await settle(); assert.equal(f.acknowledgments.length, 1);
  f.ackFailure = false;
  await auth.refreshUser(); await settle(); assert.equal(f.acknowledgments.length, 2);
  await auth.refreshUser(); await settle(); assert.equal(f.acknowledgments.length, 2);
});

test("a new cookie visible during sign-in cannot acknowledge an account before its publication", async () => {
  const {f, auth} = fixture();
  let finishRead, finishWrite;
  const read = new Promise(resolve => { finishRead = resolve; });
  const write = new Promise(resolve => { finishWrite = resolve; });
  let reads = 0; let writes = 0;
  f.cookieRead = () => ++reads === 1 ? read : Promise.resolve("connect.sid=second");
  await auth.refreshUser(); await settle();
  assert.equal(f.published.id, account.id);
  f.account = {...account, id: "second"};
  f.cookieWrite = () => { writes++; return write; };
  const login = auth.login("second@example.invalid", "synthetic");
  await settle(); assert.equal(writes, 1);
  // Simulate SecureStore returning the replacement cookie while the write's
  // promise is pending and the old account is still published.
  finishRead("connect.sid=second"); await settle();
  assert.equal(f.published.id, account.id);
  assert.equal(f.acknowledgments.length, 0);
  finishWrite(); await login; await settle();
  assert.deepEqual(f.acknowledgments, [{account: "second", platform: "android"}]);
});
