# Perfusion iOS Build 11 — Source Commit Investigation Report

**Investigation Date:** 2026-12-16  
**Scope:** Read-only forensic audit of Git history, Expo/EAS configuration, EAS API build records, and Replit Expo Launch metadata  
**Target Build Reported:** App `Perfusion`, Version `1.0.0`, Build `11`, reported Bundle ID `com.perfusion.mobile`

---

## 1. Executive Summary (Required 9-Point Report)

| Field | Finding |
| :--- | :--- |
| **1. Exact Git commit SHA for Build 11** | **UNVERIFIED — Cannot be conclusively established from workspace Git, EAS CLI, or Expo Launch logs** |
| **2. Commit message** | Unverified (no authoritative Build 11 → commit mapping exists in accessible systems) |
| **3. Commit author** | Unverified |
| **4. Commit timestamp** | Unverified |
| **5. Git branch** | Active workspace branch: `feature/mobile-clinical-advisory` (HEAD `4ebc8ae8413e4c1b42f1f3392365a5c8d567abc8`, 2026-12-16). Note: `main` is stale at `bd626d9a` (2026-09-25) and `origin/feature/mobile-clinical-advisory` is stale at `1b7c90f8` (2026-10-01). |
| **6. EAS Build ID** | **Not accessible / Not found** in `@perfusion` EAS projects (0 iOS builds exist under `@perfusion/*`; iOS builds were run under Replit-managed Expo project `3f159649-e75f-4525-93ec-54cca1d07317`, which returns `UNAUTHORIZED_ERROR` for the workspace `EXPO_TOKEN`) |
| **7. Build creation date** | Unverified (not recorded in Git, EAS `@perfusion/*`, or `getExpoLaunchLogs()`) |
| **8. Evidence supporting the identification** | See Sections 2–5 below (full Git, config, EAS GraphQL API, and Expo Launch audit) |
| **9. Confidence level** | **Unverified** |

> **Important:** Current `HEAD` (`4ebc8ae8413e4c1b42f1f3392365a5c8d567abc8`, 2026-12-16) is **NOT** Build 11. The commits from 2026-12-14 to 2026-12-16 (Phase 1 low-bandwidth work and backend handover) have never been published to Replit Production (the last `"Published your App"` checkpoint was `d43b9413e640722066f4fadff632005cdfceee6d` on 2026-11-18).

---

## 2. Critical Bundle ID Discrepancy

The request specifies Bundle ID `com.perfusion.mobile`, Version `1.0.0`, Build `11`. Workspace evidence establishes an important distinction:

- **`com.perfusion.mobile`** is the **Android** application ID (`artifacts/perfusion-mobile/app.json`, line 27). It was also the initial checked-in `expo.ios.bundleIdentifier` from `b4a9445e` (2026-05-19) until `6dcede9e29ef7e440df4025300422b92c7f33091` (2026-11-14 09:34:33 UTC).
- **`com.perfusion.workspace`** is the actual App Store Connect / Apple Developer iOS Bundle ID for Perfusion:
  - Verified in `attached_assets/crash_report_1793030259250.ips` (Apple TestFlight crash report dated `2026-10-26 21:07:44 +0530`, App Store Adam ID `6827076355`, `CFBundleIdentifier: "com.perfusion.workspace"`, `CFBundleShortVersionString: "1.0.0"`, `CFBundleVersion: "2"`).
  - Verified in `artifacts/perfusion-mobile/app.json` (line 14, updated in commit `6dcede9e` on 2026-11-14 to `"bundleIdentifier": "com.perfusion.workspace"`).
  - Verified in `artifacts/api-server/src/auth/apple-security.ts` (line 35), `artifacts/api-server/docs/apple-sign-in-audit.md` (line 37), and `artifacts/perfusion-mobile/audit/ios-login-diagnostic-handoff.md` (line 132: *"Preserve the known cloud bundle override `com.perfusion.workspace` and project `3f159649-e75f-4525-93ec-54cca1d07317`"*).

Before cross-referencing App Store Connect, verify whether the rejected Build 11 is under `com.perfusion.workspace` (the established Perfusion App Store Connect record, Adam ID `6827076355`) or a separate App Store Connect record under `com.perfusion.mobile`.

---

## 3. Build Configuration Audit

### `artifacts/perfusion-mobile/app.json`
- **App Name:** `Perfusion`
- **Slug:** `perfusion-mobile`
- **Owner:** `perfusion`
- **App Version (`expo.version`):** `1.0.0` (unchanged since initial mobile commit `b4a9445e` on 2026-05-19)
- **iOS Bundle Identifier (`expo.ios.bundleIdentifier`):** `com.perfusion.workspace` (was `com.perfusion.mobile` prior to 2026-11-14 commit `6dcede9e`)
- **iOS Build Number (`expo.ios.buildNumber`):** **Not declared in `app.json`** — managed remotely (`appVersionSource: "remote"`, `autoIncrement: true`)
- **Android Package / `versionCode`:** `com.perfusion.mobile` / `42`
- **EAS Project ID (`expo.extra.eas.projectId`):** `152f3e2b-ef3c-485d-b808-6d017eb2f925`

### `app.config.js` / `app.config.ts`
- **Not present** anywhere in the repository (static `app.json` only, as required by Replit Expo Launch).

### `artifacts/perfusion-mobile/package.json`
- **Expo SDK Version:** `~54.0.37` (Expo SDK 54)
- **React Native:** `0.81.5`
- **React:** `19.1.0`

### `artifacts/perfusion-mobile/eas.json` & Root `eas.json` / `app.json`
- `artifacts/perfusion-mobile/eas.json` uses `"cli": { "version": ">= 10.0.0", "appVersionSource": "remote" }` and `"production": { "autoIncrement": true, ... }`.
- Root `app.json` references `@perfusion/workspace` (`f9894705-e7fe-494e-af72-5adb2308283e`); root `eas.json` also uses `"appVersionSource": "remote"`.
- **Important:** Replit's **Expo Launch** does not use `eas.json` or the `@perfusion/perfusion-mobile` EAS project; it builds iOS from the published Replit checkpoint under a Replit-managed Expo project (`3f159649-e75f-4525-93ec-54cca1d07317`).

### Local Native / CI Artifacts
- `artifacts/perfusion-mobile/ios/certs/profile.mobileprovision` is `0` bytes (empty).
- No `.github/` workflows, no `.eas/` directory, and no Git tags (`git tag -l` returned empty).

---

## 4. EAS Build & Expo Launch Records Checked

### A. EAS GraphQL API (`EXPO_TOKEN` → `Tesu (robot)`, Admin on account `perfusion`)
All three projects under account `perfusion` (`ee8571d3-4d04-454e-b125-d0deccadb65f`) were queried:

| Expo Project | Project ID | Total Builds | iOS Builds | Android Builds |
| :--- | :--- | :---: | :---: | :---: |
| `@perfusion/perfusion-mobile` | `152f3e2b-ef3c-485d-b808-6d017eb2f925` | 43 | **0** | 43 (builds 1–43, latest 2026-10-26) |
| `@perfusion/workspace` | `f9894705-e7fe-494e-af72-5adb2308283e` | 4 | **0** | 4 (all `ERRORED`, latest 2026-10-22) |
| `@perfusion/perfusion` | `34cf9ecd-e6c0-4f54-973f-9b479f29ad69` | 0 | **0** | 0 |

### B. Replit-Managed iOS Expo Project (`3f159649-e75f-4525-93ec-54cca1d07317`)
- Documented in `artifacts/perfusion-mobile/audit/ios-login-diagnostic-handoff.md` (line 133) as the Expo Launch cloud project used for iOS builds.
- Querying `app.byId("3f159649-e75f-4525-93ec-54cca1d07317")` with the workspace `EXPO_TOKEN` returned:
  > `UNAUTHORIZED_ERROR: Entity Not Authorized: AppEntity[3f159649-e75f-4525-93ec-54cca1d07317]`

### C. Replit `getExpoLaunchLogs()`
- Returned `success: true`, `sessionStatus: "found"`, `launches: []` with message:
  > *"An Expo Launch session exists, but no publishing workflows are recorded for it, so this call returned no workflow logs."*
- Expo Launch only retains bounded failure logs for 30 days and does not expose historical successful build IDs, build numbers, or Git commit SHAs via workspace tools.

---

## 5. Git History & Candidate Published Checkpoints (Narrowing Context Only)

Because Replit Expo Launch builds from the current **published Replit checkpoint** (`"Published your App"` commits on `feature/mobile-clinical-advisory`), if Build 11 was produced via Replit Expo Launch after iOS diagnostics were disabled on 2026-10-27 (`19dacce1`), it would correspond to one of the published checkpoints below. **None of these is confirmed as Build 11 without Build 11's App Store Connect upload timestamp:**

| Published Commit SHA | Timestamp (UTC) | Replit Deployment Build ID | Preceding Mobile / iOS Changes Included |
| :--- | :--- | :--- | :--- |
| `41ade68f4208751b757827932d33ab62ea20d50a` | `2026-10-27 18:27:29` | `3d0f1b92-105e-417d-bd94-64dbdc89ae88` | Disabled iOS login diagnostics (`ios-login-diagnostics.json: enabled: false`) (`19dacce1`) |
| `b76eb8ecaca645a68ef07094b87654a1c14b58d0` | `2026-11-13 09:12:51` | `fd115ef6-7ad4-4f7f-b546-61e16e2d9403` | Mobile support dialer links (`6a67490e`), native Seeker access tracking (`990ea385`) |
| `d613a9166ec331d11b0f04d28a7550916e2fb6b9` | `2026-11-13 11:25:44` | `33cef1ea-f1c2-4fda-ab26-20c63b0fddec` | Billing display fixes (`3cfe745f`), all-role access tracking (`7183c291`) |
| `31422d8879ed5111854279835ed93042d9e34833` | `2026-11-13 17:22:08` | `30846120-9bd5-4a38-8a72-88b6821a72d0` | Admin user management & installation evidence (`701aad9c`) |
| `0b8b27117ef997863d6b0796e8b587230fa08514` | `2026-11-14 16:26:35` | `b4aea748-b379-42b7-935c-8b47a75a92b8` | Sign in with Apple (`18da8f54`), `bundleIdentifier` → `com.perfusion.workspace` (`6dcede9e`) |
| `5c7f07b3ff45b53c1bca35bf6a32ac208928c3c6` | `2026-11-14 17:06:13` | `7dcf113f-3e1a-4d72-8b04-69f5adeece6b` | Apple authentication security logic update (`f8512b7c`) |
| `d751bb9243919a8a4362fee04b8946a9ea517c34` | `2026-11-16 08:38:21` | `4d014ff3-d30e-4112-9a4a-9406cba16d38` | Post-Nov-14 deployment checkpoint |
| `d43b9413e640722066f4fadff632005cdfceee6d` | `2026-11-18 08:01:10` | `c637b922-518c-4253-8dab-e73ff74f3766` | Most recent published Replit checkpoint (`1b3419fd` `.replitignore` update) |

> Note: Prior TestFlight builds documented in `attached_assets/` include Build 2 (2026-10-26, `crash_report_1793030259250.ips`), Build 3, and Build 4 (2026-10-27 diagnostic builds). Builds 5–11 are not logged in the workspace.

---

## 6. Missing Information & How to Retrieve the Exact Commit

To confirm the exact Git commit SHA for Build 11 with 100% certainty:

1. **Inspect Build 11 in App Store Connect (Required First Step):**
   - Go to **App Store Connect → Perfusion → TestFlight / App Store → Version 1.0.0 → Build 11**.
   - Record:
     - Exact **Bundle Identifier** (`com.perfusion.workspace` vs. `com.perfusion.mobile`).
     - Exact **Upload / Build Timestamp** (including timezone).
     - **Build Metadata / SDK / Xcode version** and whether it was uploaded via Expo Launch or external Xcode/Transporter.
2. **Match Against Replit Expo Launch / Publishing History:**
   - Open the **Replit Publish** pane (iOS / Expo Launch history) or contact Replit Support with Expo project ID `3f159649-e75f-4525-93ec-54cca1d07317` and Build `11`'s timestamp to obtain the exact Expo Build ID and source checkpoint revision.
   - Cross-check Build 11's upload timestamp against the `"Published your App"` checkpoints in Section 5 — Expo Launch builds from the most recently published Replit checkpoint active when the build was triggered.
3. **If Built Outside Replit (External EAS Account or Local Mac / External Dev Team):**
   - Check the external Expo account's EAS Builds list for the exact `gitCommitHash` recorded on Build `11`, or check the external developer's CI/Xcode archive log.
