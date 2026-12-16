# Perfusion iOS — Technical & App Store Configuration Audit

**Audit Date:** 2026-12-16  
**Audit Mode:** Read-only inspection of Expo/EAS configs, config plugins, entitlements, permissions, Apple Sign-In, push notifications, and Universal Links  

---

## 1. Core Expo & EAS Configuration Files (Verified)

### `artifacts/perfusion-mobile/app.json`
- **No dynamic `app.config.js` or `app.config.ts`** exists; configuration is strictly static JSON.
- **iOS Block (`expo.ios`, lines 11–25):**
  - `usesAppleSignIn`: `true` (enables `com.apple.developer.applesignin` entitlement during prebuild)
  - `supportsTablet`: `false`
  - `bundleIdentifier`: `"com.perfusion.workspace"` *(updated from `"com.perfusion.mobile"` in commit `6dcede9e` on 2026-11-14)*
  - `associatedDomains`: `["applinks:perfusionhealth.com"]`
  - `bitcode`: `false`
  - `infoPlist.ITSAppUsesNonExemptEncryption`: `false`
- **EAS Project ID (`expo.extra.eas.projectId`, line 153):** `152f3e2b-ef3c-485d-b808-6d017eb2f925` (`@perfusion/perfusion-mobile` — used for Android EAS builds only; Replit Expo Launch overrides this for iOS with project `3f159649-e75f-4525-93ec-54cca1d07317`).
- **Root `app.json` / `eas.json`:** Legacy/root files exist at `./app.json` (`projectId: f9894705-e7fe-494e-af72-5adb2308283e`, `@perfusion/workspace`) and `./eas.json` (`cli.version: >= 24.7.0`). Neither has any iOS builds.

### `artifacts/perfusion-mobile/eas.json`
- `cli.version`: `>= 10.0.0`, `cli.appVersionSource`: `"remote"`
- Profiles (`development`, `preview`, `production`): All set `EXPO_PUBLIC_DOMAIN: "perfusionhealth.com"`.
- `production`: `autoIncrement: true`, `ios.buildArtifactPaths: ["generated-artifacts/ios-login/**/*"]`.
- **Important:** Replit's **Expo Launch** does not consume `eas.json`; it uses Replit's managed build pipeline.

---

## 2. iOS Permission Descriptions (`Info.plist`) (Verified)

Declared in `artifacts/perfusion-mobile/app.json`:

| Info.plist Key | Declared Usage Description | Source Lines |
| :--- | :--- | :--- |
| `NSCameraUsageDescription` | `"Perfusion uses the camera for secure video consultations and clinical file capture."` *(also overridden/configured in `@config-plugins/react-native-webrtc` & `./plugins/withSafeCallKit`)* | `app.json` lines 19, 115, 131 |
| `NSMicrophoneUsageDescription` | `"Perfusion uses the microphone for secure voice and video consultations."` *(also configured in `@config-plugins/react-native-webrtc` & `./plugins/withSafeCallKit`)* | `app.json` lines 20, 116, 130 |
| `NSUserNotificationsUsageDescription` | `"Perfusion sends consultation, Case File, and call notifications."` | `app.json` line 21 |
| `ITSAppUsesNonExemptEncryption` | `false` | `app.json` line 22 |

- **Not declared:** `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysUsageDescription`, `NSPhotoLibraryUsageDescription` *(note: `expo-image-picker` is installed in `package.json` line 37, though not explicitly listed in `app.json` `plugins`; if photo library access is invoked on iOS, the next developer should verify whether `expo-image-picker` plugin / `NSPhotoLibraryUsageDescription` is required)*.

---

## 3. Config Plugins Affecting iOS Native Project (Verified)

Listed in `artifacts/perfusion-mobile/app.json` (lines 80–145):

1. **`expo-apple-authentication`** — adds Sign in with Apple entitlement (`com.apple.developer.applesignin`) and native module.
2. **`expo-router`** (`origin: "https://replit.com/"`) — file-based routing & deep linking.
3. **`expo-font`** & **`expo-asset`** — bundled fonts (`Inter`, `Sora`) & static assets.
4. **`expo-splash-screen`** — native splash (`#7A2E4D` background, `perfusion-splash-mark.png`, `imageWidth: 230`, `contain`).
5. **`expo-web-browser`** — ASWebAuthenticationSession for Google OAuth PKCE browser handoff.
6. **`expo-notifications`** — APNs notification registration & handling.
7. **`@stream-io/video-react-native-sdk`** + **`@config-plugins/react-native-webrtc`** — WebRTC & Stream Video native setup (adds VoIP/audio background capabilities and WebRTC permissions during prebuild).
8. **`./plugins/withSafeCallKit`** — wraps `expo-callkit-telecom/app.plugin.js` (iOS CallKit + PushKit VoIP push, ringtone `./assets/audio/perfusion_ring.wav`, `includesCallsInRecents: false`, `incomingCallTimeout: 45`). Custom native patches inside `withSafeCallKit.js` target Android only.
9. **`./plugins/withCallAudioRouting`** — patches `@stream-io/video-react-native-sdk/ios/StreamInCallManager.swift`, `StreamInCallManager.m`, and `expo-callkit-telecom/ios/Managers/AudioManager.swift` during prebuild so Stream and CallKit coordinate `AVAudioSession` ownership cleanly.
10. **`./plugins/withCallPiP`** — Android-only (`withAndroidManifest`, `withMainActivity`, `withAppBuildGradle`, Android `withDangerousMod`); does not modify iOS.
11. **`expo-build-properties`** — Android `minSdkVersion: 24` only; no iOS overrides.
12. **`./plugins/withIOSLoginDiagnostics`** — **currently inactive** (`ios-login-diagnostics.json` has `"enabled": false`, line 9 returns `config` untouched). When enabled, modifies Xcode Release bundle phase to retain Hermes source maps.

---

## 4. Sign in with Apple Configuration (Verified)

- **Mobile Client:**
  - `expo-apple-authentication` (`~8.0.8`), `ios.usesAppleSignIn: true` in `app.json` (line 12).
  - Native Apple Sign-In button shown on iOS only when both device and backend `/api/auth/apple/availability` report iOS availability (`artifacts/api-server/docs/apple-sign-in-setup.md`).
- **Backend Verification (`artifacts/api-server/src/auth/apple-security.ts` & `docs/apple-sign-in-setup.md`):**
  - Enforces `APPLE_IOS_CLIENT_ID === "com.perfusion.workspace"` (line 35 of `apple-security.ts`).
  - Required backend Secrets (names only — values not in repo): `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_IOS_CLIENT_ID`, `APPLE_SERVICE_ID`, `APPLE_REDIRECT_URI` (`https://perfusionhealth.com/api/auth/apple/callback`).
  - Verifies RS256 signatures against Apple JWKS, issuer, audience, nonce, and PKCE single-use transactions.

---

## 5. Push Notifications & Universal Links (Verified + Config Mismatch Flagged)

- **Push Notifications:**
  - Standard notifications via `expo-notifications` → `POST /api/push/mobile-token` (`artifacts/perfusion-mobile/contexts/AuthContext.tsx`).
  - Incoming VoIP calls via `expo-callkit-telecom` (PushKit / CallKit) (`artifacts/perfusion-mobile/contexts/CallContext.tsx`, `lib/native-calls.ts`).
- **Universal Links (`apple-app-site-association`):**
  - `app.json` declares `associatedDomains: ["applinks:perfusionhealth.com"]` (lines 15–17).
  - Backend serves `/.well-known/apple-app-site-association` in `artifacts/api-server/src/services/platform-access.ts` (lines 42–50), requiring `IOS_APP_TEAM_ID` env var (returns HTTP 503 if unset) and routing paths `["/open-app", "/open-app/*", "/case-file/*"]`.
  - **⚠️ Handover Configuration Discrepancy Found:** Line 4 of `artifacts/api-server/src/services/platform-access.ts` hardcodes `const BUNDLE_ID = "com.perfusion.mobile"`, which generates `appID: "${teamId}.com.perfusion.mobile"` in `apple-app-site-association`, whereas `app.json` and Apple Sign-In use `com.perfusion.workspace`. The next developer should align this when enabling iOS Universal Links.

---

## 6. Information Unavailable from the Repository

- **Actual Apple Developer Portal Entitlements & Provisioning Profiles** (`artifacts/perfusion-mobile/ios/certs/profile.mobileprovision` is `0` bytes; `Certificates.p12` is an opaque binary not inspected).
- **APNs Authentication Key (.p8) / VoIP Push Certificate** configuration in Apple Developer Portal and Expo Launch.
- **Actual Xcode Project / `Podfile` / `Info.plist`** generated in the cloud build for Build 11 (since `ios/` is generated at prebuild time and not committed).
- **Whether `IOS_APP_TEAM_ID`, `APP_STORE_URL`, `APP_STORE_ID`, or the six `APPLE_*` secrets** are set to valid values in the live Production environment.
