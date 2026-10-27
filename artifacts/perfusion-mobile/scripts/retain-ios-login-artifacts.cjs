// Runs in the existing iOS Release bundle phase, not on a user's device.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const settings = require("../ios-login-diagnostics.json");
if (settings.enabled !== true) process.exit(0);
const output = path.join(root, "generated-artifacts/ios-login");
const map = path.join(output, "main.jsbundle.map");
const bundle = path.join(
  process.env.CONFIGURATION_BUILD_DIR || "",
  process.env.UNLOCALIZED_RESOURCES_FOLDER_PATH || "",
  "main.jsbundle",
);
if (!fs.existsSync(map) || !fs.existsSync(bundle)) {
  throw new Error("Diagnostic Release build is missing its exact source map or bundled JavaScript. Do not distribute it as a diagnostic build.");
}
const source = require("../lib/ios-login-build.json");
if (!/^[a-f0-9]{64}$/.test(source.sourceDigest) || source.captureBuild === "unprepared") {
  throw new Error("Diagnostic Release source identifiers were not prepared. Do not distribute this build.");
}
fs.copyFileSync(bundle, path.join(output, "main.jsbundle"));
const digest = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const safe = (value) => typeof value === "string" && /^[a-zA-Z0-9._-]{1,100}$/.test(value) ? value : "unknown";
fs.writeFileSync(path.join(output, "build-metadata.json"), JSON.stringify({
  ...source,
  bundleIdentifier: safe(process.env.PRODUCT_BUNDLE_IDENTIFIER),
  nativeBuild: safe(process.env.CURRENT_PROJECT_VERSION),
  version: safe(process.env.MARKETING_VERSION),
  bundleSha256: digest(bundle),
  sourceMapSha256: digest(map),
}, null, 2));
// Deliberately outside the .app/IPA; maps and sources must not ship to patients.
console.log("[perfusion-ios-login-artifacts] Exact bundle, composed source map and build metadata retained in generated-artifacts/ios-login.");
