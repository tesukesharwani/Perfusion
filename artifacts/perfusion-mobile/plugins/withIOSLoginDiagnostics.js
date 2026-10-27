const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { withXcodeProject } = require("expo/config-plugins");
const settings = require("../ios-login-diagnostics.json");

// Only an iOS mod is registered. Android generation is not modified.
module.exports = function withIOSLoginDiagnostics(config) {
  if (settings.enabled !== true) return config;
  return withXcodeProject(config, (mod) => {
    const root = mod.modRequest.projectRoot;
    const output = path.join(root, "generated-artifacts/ios-login");
    fs.mkdirSync(output, { recursive: true });
    const files = [];
    const collect = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) collect(file);
        else if (/\.(tsx?|[cm]?js|json|yaml)$/.test(entry.name) &&
                 entry.name !== "ios-login-build.json") files.push(file);
      }
    };
    for (const folder of ["app", "components", "constants", "contexts", "hooks", "lib", "plugins", "scripts"]) {
      collect(path.join(root, folder));
    }
    // Include shared source when available in the cloud monorepo, never .env,
    // google-services.json, credentials, clinical uploads or arbitrary assets.
    collect(path.resolve(root, "../../lib/api-client-react/src"));
    collect(path.resolve(root, "../../lib/legal"));
    for (const name of ["app.json", "eas.json", "ios-login-diagnostics.json", "package.json", "babel.config.js", "metro.config.js"]) {
      files.push(path.join(root, name));
    }
    const lock = path.resolve(root, "../../pnpm-lock.yaml");
    if (fs.existsSync(lock)) files.push(lock);
    const manifest = files.sort().map((file) => ({
      path: path.relative(root, file).split(path.sep).join("/"),
      sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
    }));
    const metadata = {
      formatVersion: settings.formatVersion,
      sourceDigest: crypto.createHash("sha256").update(JSON.stringify(manifest)).digest("hex"),
      captureBuild: crypto.randomUUID(),
    };
    fs.writeFileSync(path.join(root, "lib/ios-login-build.json"), JSON.stringify(metadata, null, 2) + "\n");
    fs.writeFileSync(path.join(output, "source-manifest.json"), JSON.stringify({ ...metadata, files: manifest }, null, 2));

    const phases = mod.modResults.hash.project.objects.PBXShellScriptBuildPhase;
    const candidates = Object.keys(phases).filter((key) =>
      !key.endsWith("_comment") && typeof phases[key].shellScript === "string" &&
      phases[key].shellScript.includes("react-native-xcode.sh"));
    if (candidates.length !== 1) {
      throw new Error("iOS login diagnostics requires exactly one React Native bundle phase. No phase was changed.");
    }
    const phase = phases[candidates[0]];
    let script = JSON.parse(phase.shellScript);
    const prefix = '# PERFUSION_IOS_LOGIN_DIAGNOSTICS_BEGIN\n' +
      'if [ "$CONFIGURATION" = "Release" ]; then\n' +
      '  export PERFUSION_DIAGNOSTIC_ARTIFACTS="$PROJECT_DIR/../generated-artifacts/ios-login"\n' +
      '  mkdir -p "$PERFUSION_DIAGNOSTIC_ARTIFACTS"\n' +
      '  export SOURCEMAP_FILE="$PERFUSION_DIAGNOSTIC_ARTIFACTS/main.jsbundle.map"\n' +
      'fi\n# PERFUSION_IOS_LOGIN_DIAGNOSTICS_END\n';
    const suffix = '\n# PERFUSION_IOS_LOGIN_DIAGNOSTICS_RETAIN\n' +
      'if [ "$CONFIGURATION" = "Release" ]; then\n' +
      '  "${NODE_BINARY:-node}" "$PROJECT_DIR/../scripts/retain-ios-login-artifacts.cjs"\n' +
      'fi\n';
    // Idempotent on a repeated prebuild; do not duplicate the original bundle command.
    script = script.replace(/# PERFUSION_IOS_LOGIN_DIAGNOSTICS_BEGIN[\s\S]*?# PERFUSION_IOS_LOGIN_DIAGNOSTICS_END\n/, "")
      .replace(/\n# PERFUSION_IOS_LOGIN_DIAGNOSTICS_RETAIN[\s\S]*$/, "");
    phase.shellScript = JSON.stringify(prefix + script + suffix);
    return mod;
  });
};
