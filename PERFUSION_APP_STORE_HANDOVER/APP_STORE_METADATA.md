# Perfusion iOS — App Store Metadata Audit

**Audit Date:** 2026-12-16  
**Audit Mode:** Read-only repository audit  
**Scope:** Mobile app configuration (`artifacts/perfusion-mobile/`), backend store-link config, and workspace documentation  

> **Important:** Presence of a value in source code does **not** prove it was submitted to or approved in App Store Connect. Items below are explicitly classified as **Verified**, **Inferred**, or **Unavailable**.

---

## 1. Verified Information Found in the Repository

| Metadata Field | Verified Value | Exact Source & Evidence |
| :--- | :--- | :--- |
| **App Name** | `Perfusion` | `artifacts/perfusion-mobile/app.json` (line 3: `"name": "Perfusion"`), `attached_assets/crash_report_1793030259250.ips` (line 1: `"app_name":"Perfusion"`) |
| **Expo Slug / Owner** | `perfusion-mobile` / `perfusion` | `artifacts/perfusion-mobile/app.json` (line 4, line 150) |
| **Bundle Identifier (iOS)** | `com.perfusion.workspace` *(historical checked-in value prior to 2026-11-14 commit `6dcede9e` was `com.perfusion.mobile`)* | `artifacts/perfusion-mobile/app.json` (line 14), `attached_assets/crash_report_1793030259250.ips` (line 1: `"bundleID":"com.perfusion.workspace"`), `artifacts/api-server/src/auth/apple-security.ts` (line 35) |
| **App Store Adam ID (TestFlight evidence)** | `6827076355` | `attached_assets/crash_report_1793030259250.ips` (line 1: `"adam_id":"6827076355"`, `"itemID":"6827076355"`) |
| **App Version (`CFBundleShortVersionString`)** | `1.0.0` | `artifacts/perfusion-mobile/app.json` (line 5: `"version": "1.0.0"`), `attached_assets/crash_report_1793030259250.ips` (line 29: `"CFBundleShortVersionString":"1.0.0"`) |
| **Build Number (`CFBundleVersion`)** | **Not hardcoded in `app.json`** — remotely auto-incremented (`appVersionSource: "remote"`, `autoIncrement: true`) | `artifacts/perfusion-mobile/eas.json` (lines 4, 19, 28); `artifacts/perfusion-mobile/app.json` has no `ios.buildNumber` field |
| **Orientation** | Portrait only (`"portrait"`) | `artifacts/perfusion-mobile/app.json` (line 6) |
| **Supported Device Configurations (iOS)** | iPhone (`"supportsTablet": false`) | `artifacts/perfusion-mobile/app.json` (line 13: `"supportsTablet": false`). *(Note: iPhone-only apps can still run in compatibility mode on iPad, as seen in `crash_report_1793030259250.ips` on `iPad7,11`)* |
| **User Interface Style** | Light mode only (`"light"`) | `artifacts/perfusion-mobile/app.json` (line 9) |
| **Export Compliance (`ITSAppUsesNonExemptEncryption`)** | `false` | `artifacts/perfusion-mobile/app.json` (line 22) |
| **Bitcode** | `false` | `artifacts/perfusion-mobile/app.json` (line 24) |
| **Expo SDK / React Native Version** | Expo `~54.0.37` (SDK 54), React Native `0.81.5`, React `19.1.0`, New Architecture enabled (`"newArchEnabled": true`) | `artifacts/perfusion-mobile/package.json` (lines 30, 51, 72, 85–86), `artifacts/perfusion-mobile/app.json` (line 10) |
| **URL Scheme** | `perfusion-mobile` | `artifacts/perfusion-mobile/app.json` (line 8) |
| **Associated Domains** | `applinks:perfusionhealth.com` | `artifacts/perfusion-mobile/app.json` (lines 15–17) |
| **Website / Support Domain** | `https://perfusionhealth.com` | `artifacts/perfusion-mobile/eas.json` (lines 11, 21, 33), `lib/legal/privacy-policy.json` (line 57) |
| **Privacy Contact Email** | `mail@perfusionhealth.in` | `lib/legal/privacy-policy.json` (line 55) |
| **Legal Entity Name** | `Perfusion Healthcare Private Limited` / `Perfusion Healthcare Pvt. Ltd.` (CIN: `U86900CT2026PTC020133`) | `artifacts/api-server/src/services/agreement-text.ts` (lines 3–4), `lib/legal/privacy-policy.json` (line 54) |
| **Platform Store Link Env Vars (Backend)** | `APP_STORE_URL`, `APP_STORE_ID`, `GOOGLE_PLAY_URL` (values not checked into repo) | `artifacts/api-server/src/services/platform-access.ts` (lines 16–24) |

---

## 2. Information Inferred from Implementation

| Metadata Field | Inferred Value | Basis in Code |
| :--- | :--- | :--- |
| **Supported Languages** | English (`en` / `en-IN` date/currency formatting) | All UI strings across `artifacts/perfusion-mobile/app/` and `lib/legal/privacy-policy.json` are authored solely in English; no `i18next` or `expo-localization` multi-language bundles are configured. |
| **Minimum iOS Version** | **iOS 15.1** (Expo SDK 54 / React Native 0.81 default) | `artifacts/perfusion-mobile/app.json` configures `expo-build-properties` only for Android (`minSdkVersion: 24`, lines 136–142) and sets no custom `ios.deploymentTarget`; Expo SDK 54 / RN 0.81 defaults to iOS 15.1 during `expo prebuild`. *(Actual compiled `MinimumOSVersion` in the submitted IPA is unverified without inspecting the binary or App Store Connect.)* |
| **Primary Product Description (Domain Summary)** | B2B doctor-to-doctor clinical consultation, inpatient tele-consultation, clinical advisory, lab & radiology coordination platform connecting peripheral hospitals (Care Seekers) with specialist physicians (Providers) across India. | `lib/legal/privacy-policy.json` (line 8), `artifacts/api-server/src/services/agreement-text.ts` (lines 17–29), `replit.md` (lines 3, 42–51). **Not** an App Store Connect marketing listing. |
| **Likely App Category** | Medical (primary) | Clinical tele-consultation platform for doctors/hospitals; **no category field exists in repository configs**. |

---

## 3. Information Unavailable from the Repository

The following App Store Connect listing fields do **not** exist in this repository and must be retrieved from App Store Connect or the previous developer:

- **App Store Subtitle** (30-character listing subtitle)
- **App Store Promotional Text** & **Full App Store Description** submitted to Apple
- **App Store Keywords** (100-character search keyword string)
- **App Store Primary & Secondary Categories** (selected in App Store Connect)
- **Age Rating** & App Store Content Rights declarations
- **Copyright string** (e.g., `© 2026 Perfusion Healthcare Pvt. Ltd.`)
- **Support URL** & **Marketing URL** entered in App Store Connect
- **Actual App Store Connect URL** (`APP_STORE_URL` / `APP_STORE_ID` production env values)
- **Exact Build Number & Source Commit of Rejected Build 11** (see `BUILD_11_SOURCE_COMMIT_REPORT.md`)
- **App Review Information** (demo account credentials, reviewer notes, rejection messages/Resolution Center correspondence)
- **Pricing & Availability** (countries/territories, B2B/public distribution)
