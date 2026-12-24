import type { Express } from "express";

const PUBLIC_APP_LINK_ORIGIN = "https://perfusionhealth.com";
const IOS_BUNDLE_ID = "com.perfusion.workspace";
const ANDROID_PACKAGE_NAME = "com.perfusion.mobile";
export const DEVICE_REGISTRATION_MESSAGE = "Register your phone or tablet in the Perfusion app to receive calls for this consultation.";

function httpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch { return null; }
}

export function platformAccessConfig(env: NodeJS.ProcessEnv = process.env) {
  const googlePlayUrl = httpsUrl(env.GOOGLE_PLAY_URL);
  const appStoreUrl = httpsUrl(env.APP_STORE_URL);
  const configured = !!googlePlayUrl && !!appStoreUrl;
  return {
    gateEnabled: env.TOUCH_DEVICE_GATE_ENABLED === "true" && configured,
    configured,
    googlePlayUrl,
    appStoreUrl,
    appStoreId: /^\d+$/.test(env.APP_STORE_ID || "") ? env.APP_STORE_ID! : null,
    appLinkBaseUrl: `${PUBLIC_APP_LINK_ORIGIN}/open-app`,
    registrationMessage: DEVICE_REGISTRATION_MESSAGE,
  };
}

export function appAssociationConfig(env: NodeJS.ProcessEnv = process.env) {
  const teamId = /^[A-Z0-9]{10}$/.test(env.IOS_APP_TEAM_ID || "") ? env.IOS_APP_TEAM_ID! : null;
  const fingerprints = (env.ANDROID_APP_LINK_SHA256_FINGERPRINTS || "").split(",").map(s => s.trim())
    .filter(s => /^(?:[A-Fa-f0-9]{2}:){31}[A-Fa-f0-9]{2}$/.test(s));
  return { teamId, fingerprints };
}

export function registerPlatformAccessRoutes(app: Express) {
  app.get("/api/platform-access", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(platformAccessConfig());
  });
  app.get(["/.well-known/apple-app-site-association", "/api/.well-known/apple-app-site-association"], (_req, res) => {
    const { teamId } = appAssociationConfig();
    res.setHeader("Cache-Control", "no-store");
    if (!teamId) return res.status(503).json({ error: "IOS_APP_TEAM_ID is not configured; Universal Links are not active." });
    return res.json({ applinks: { apps: [], details: [{
      appID: `${teamId}.${IOS_BUNDLE_ID}`,
      paths: ["/open-app", "/open-app/*", "/case-file/*"],
    }] } });
  });
  app.get(["/.well-known/assetlinks.json", "/api/.well-known/assetlinks.json"], (_req, res) => {
    const { fingerprints } = appAssociationConfig();
    res.setHeader("Cache-Control", "no-store");
    if (!fingerprints.length) return res.status(503).json({ error: "ANDROID_APP_LINK_SHA256_FINGERPRINTS is not configured; App Links are not active." });
    return res.json([{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: ANDROID_PACKAGE_NAME, sha256_cert_fingerprints: fingerprints },
    }]);
  });
}
