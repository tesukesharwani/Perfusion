# Perfusion iOS — Git Change History (Apple Review & Compliance)

**Audit Date:** 2026-12-16  
**Active Branch:** `feature/mobile-clinical-advisory` (`4ebc8ae8413e4c1b42f1f3392365a5c8d567abc8`)  
**Stale Branches:** `main` (`bd626d9a`, 2026-09-25), `origin/feature/mobile-clinical-advisory` (`1b7c90f8`, 2026-10-01)  

---

## 1. Chronological iOS / Apple Compliance Commits

| Commit SHA | Date (UTC) | Author | Summary & Key Before/After Changes |
| :--- | :--- | :--- | :--- |
| `07214724` | `2026-10-11 19:00:52` | Replit Agent | **Privacy Policy added across Web & Mobile** (12 files: `lib/legal/privacy-policy.json`, `artifacts/perfusion-mobile/app/privacy-policy.tsx`, `app/login.tsx`, `artifacts/perfusion-web/src/pages/privacy-policy.tsx`). Accessible without login. |
| `c8812485` | `2026-10-21 14:14:45` | Replit Agent | **Account Deletion implemented** (14 files, +900/-2: `app/account-deletion.tsx`, `app/(tabs)/profile.tsx`, web `/account-deletion`, backend `/api/account-deletion/*` & admin completion flow). |
| `cc262a05` | `2026-10-22 11:11:45` | Replit Agent | **Privacy Policy clinical-data advertising ban strengthened** (`lib/legal/privacy-policy.json`, +12/-6). |
| `07fedf54` | `2026-10-23 08:23:48` | Replit Agent | **Mobile app.json & EAS settings updated** (`EXPO_PUBLIC_DOMAIN: perfusionhealth.com` in production profile, Android `versionCode: 42`). |
| `54c075b7` | `2026-10-27 05:05:49` | tesukesharwani | **Isolated iOS Release login crash capture added** (`plugins/withIOSLoginDiagnostics.js`, `ios-login-diagnostics.json`, recovery/export screen, Hermes source-map retention). |
| `1dd712e4`–`01376c2a` | `2026-10-27 08:11–15:11` | Replit Agent | **iOS TestFlight login crash investigation & CallKit/tab-layout fixes** (6 commits narrowing and fixing the post-login Hermes/CallKit crash). |
| `19dacce1` | `2026-10-27 18:12:44` | Replit Agent | **Disabled iOS login diagnostics for App Store release** (`artifacts/perfusion-mobile/ios-login-diagnostics.json`: `"enabled": true` → `"enabled": false`). |
| `7183c291` | `2026-11-13 11:10:13` | karankhilnanii1 | **Private all-role Android, iOS, and Web account access tracking** (`lib/mobile-access.ts`, Admin statuses). |
| `18da8f54` | `2026-11-14 07:07:03` | Replit Agent | **Sign in with Apple implemented across Mobile, Web, and Backend** (41 files, +2207/-22): added `expo-apple-authentication ~8.0.8`, `ios.usesAppleSignIn: true`, `AppleSignInButton.ios.tsx`, `apple-security.ts`, `apple-identity.ts`, `apple-routes.ts`, `users.apple_subject`, OpenAPI contracts, and 15 Apple tests. |
| `6dcede9e` | `2026-11-14 09:34:33` | Replit Agent | **Corrected iOS Bundle ID to App Store identity** (2 files, +2/-2): `artifacts/perfusion-mobile/app.json` (`"bundleIdentifier": "com.perfusion.mobile"` → `"com.perfusion.workspace"`) and `artifacts/api-server/src/auth/apple-security.ts` (`APPLE_IOS_CLIENT_ID` check → `"com.perfusion.workspace"`). |
| `55c9ae78` | `2026-11-14 13:37:41` | Replit Agent | **Updated Apple Sign-In docs & test cases** for `com.perfusion.workspace`. |
| `f8512b7c` | `2026-11-14 16:53:05` | Replit Agent | **Added temporary Apple config diagnostic logging** (`artifacts/api-server/src/auth/apple-security.ts`, +21/-7: `console.warn("[apple-config-diagnostic] ...")` for each validation failure category). **Still present in HEAD.** |
| `d43b9413` | `2026-11-18 08:01:10` | Replit Agent | **Last `"Published your App"` checkpoint** (Deployment Build ID `c637b922-518c-4253-8dab-e73ff74f3766`). |

---

## 2. Unpublished Changes Since Last Published Checkpoint (`d43b9413` Nov 18 → HEAD `4ebc8ae8` Dec 16)

`git diff --stat d43b9413e640722066f4fadff632005cdfceee6d..HEAD` shows **52 files changed (+2,587 / -105 lines)**, none of which are live in Production or in any existing iOS binary:

- **Phase 1 Low-Bandwidth Optimisation (2026-12-14, commits `63db061d`–`ebe6734c`):**
  - Backend: HTTP compression (`compression.ts`), conditional ETag (`conditional-etag.ts`), cursor pagination (`cursor-pagination.ts`), provider billing summary optimization (`routes.ts`).
  - Mobile: Network status monitoring & banner (`NetworkContext.tsx`, `NetworkStatusBanner.tsx`), adaptive polling (`useAdaptivePollInterval.ts`), image upload optimization (`booking-image-optimization.ts`, `image-optimization-policy.ts`), cursor pagination in `consultations.tsx` & `billing.tsx`, request timeouts (`request-timeout.ts`).
  - Web: Network status banner & adaptive polling.
- **Handover & Audit Artifacts (2026-12-16, commit `4ebc8ae8` + untracked reports):**
  - `generated-artifacts/PERFUSION_BACKEND_HANDOVER.zip`, `BUILD_11_SOURCE_COMMIT_REPORT.md`, `PERFUSION_APP_STORE_HANDOVER/`, `PERFUSION_APPLE_REJECTION_HANDOVER/`.
