# Perfusion iOS — App Privacy & Data Collection Audit

**Audit Date:** 2026-12-16  
**Audit Mode:** Read-only code & dependency audit  
**Scope:** `artifacts/perfusion-mobile/`, `artifacts/api-server/`, `lib/db/src/schema/`, `lib/legal/privacy-policy.json`  

> **Important:** This audit documents what the **source code** collects, stores, and transmits. It does **not** confirm what was actually declared in Apple's App Store Connect "App Privacy" nutrition label questionnaire.

---

## 1. Verified Data Categories Collected by the Application

| Data Category | Collected? | Specific Data Elements | Linked to User Identity? | Primary Implementation Evidence |
| :--- | :---: | :--- | :---: | :--- |
| **Account & Contact Info** | **Yes** | Full name, email address, phone number, role (`care_seeker` / `provider` / `admin`), password hash, Google OAuth subject/email, Apple Sign-In subject (`apple_subject`), hospital/organization name, designation, city/address, medical registration/qualifications, specialization, profile photo, digital signature image | **Yes** | `lib/db/src/schema/models/auth.ts`, `artifacts/perfusion-mobile/app/register.tsx`, `complete-profile.tsx`, `edit-seeker-profile.tsx`, `edit-provider-profile.tsx`, `artifacts/api-server/src/auth/` |
| **Health & Clinical Info (PHI)** | **Yes** | Patient demographics (name, age, sex, hospital patient ID), presenting complaint, history of present illness, comorbidities, past medical history, vital signs (BP, HR, SpO₂, temp, RR, GCS, intake/output, hourly urine output), clinical chat messages, specialist Clinical Advisories & signed follow-ups | **Yes** (linked to Seeker hospital account, Provider consultant account, booking ID, and permanent patient record) | `lib/db/src/schema/schema.ts`, `artifacts/perfusion-mobile/app/new-consultation.tsx`, `artifacts/perfusion-mobile/app/case-file/[bookingId].tsx`, `artifacts/perfusion-mobile/app/patients/[patientId].tsx`, `artifacts/api-server/src/services/prescription-pdf.ts` |
| **Uploaded Documents & Media** | **Yes** | Medical reports (PDFs), treatment charts, clinical photos (with EXIF dimensions/capture timestamp retained on booking uploads), clinical videos (≤120s), chat attachments, Clinical Advisory PDFs & attachments, consultant signatures/photos | **Yes** | `artifacts/perfusion-mobile/app/new-consultation.tsx`, `artifacts/perfusion-mobile/app/case-file/[bookingId].tsx`, `artifacts/api-server/src/services/supabase-storage.ts`, `artifacts/api-server/src/routes/routes.ts` |
| **Audio & Video Call Data** | **Yes** | Real-time consultation audio and video streams (Stream Video / WebRTC), call participant metadata, call logs/status, callback device phone numbers & device labels | **Yes** | `artifacts/perfusion-mobile/app/call/[bookingId].tsx`, `artifacts/perfusion-mobile/contexts/CallContext.tsx`, `artifacts/perfusion-mobile/app/callback-device.tsx`, `artifacts/api-server/src/services/stream-video.ts` |
| **Financial / Billing Info** | **Yes** | Consultation fees, billing summaries, invoices, entitlement/subscription billing metadata; Razorpay payment integration on backend | **Yes** | `artifacts/perfusion-mobile/app/(tabs)/billing.tsx`, `artifacts/api-server/src/routes/routes.ts`, `lib/billing-presentation/` |
| **Device & Push Identifiers** | **Yes** | App-generated installation ID (`perfusion_push_device_id` stored in `expo-secure-store`), Expo push token, APNs/VoIP push token (`expo-callkit-telecom`), platform (`ios` / `android`), device label for callback routing | **Yes** | `artifacts/perfusion-mobile/lib/push-device.ts`, `artifacts/perfusion-mobile/contexts/AuthContext.tsx`, `artifacts/perfusion-mobile/contexts/CallContext.tsx`, `artifacts/api-server/src/routes/routes.ts` (`/api/push/mobile-token`) |
| **Usage / Access Observation** | **Yes (minimal)** | Private account access observation recording platform (`ios` / `android` / `web`) and timestamp at most once per 30s on authenticated refresh, displayed in Admin User Management | **Yes** | `artifacts/perfusion-mobile/lib/mobile-access.ts` |
| **Diagnostics (iOS Release Login Capture)** | **Disabled in current code** (`enabled: false`) | Local-only stage breadcrumb logger (`perfusion-ios-login.jsonl`, max 160 records / 96 KiB) with **no network transmission** and no PII/credentials/tokens; currently disabled (`ios-login-diagnostics.json: "enabled": false`) | **No** (local device only, user-initiated share only when enabled) | `artifacts/perfusion-mobile/ios-login-diagnostics.json`, `artifacts/perfusion-mobile/lib/ios-login-diagnostics.ios.ts`, `artifacts/perfusion-mobile/audit/ios-login-diagnostic-handoff.md` |
| **GPS / Precise Location Data** | **No** (only manually typed city/hospital address strings) | `expo-location` (`~19.0.8`) is listed in `artifacts/perfusion-mobile/package.json` (line 40) as a devDependency, **but is never imported or called anywhere** in `artifacts/perfusion-mobile/`. No `NSLocationWhenInUseUsageDescription` or `NSLocationAlwaysUsageDescription` is declared in `app.json`. | N/A for GPS; typed hospital city/address is linked to account | `rg "expo-location"` shows zero code imports; `artifacts/perfusion-mobile/app.json` (lines 18–23, 56–59 explicitly blocks Android coarse/fine location) |

---

## 2. Third-Party SDKs & External Services

### Installed Mobile SDKs (`artifacts/perfusion-mobile/package.json`)
- **Stream Video & WebRTC:** `@stream-io/video-react-native-sdk` (`^1.45.2`), `@stream-io/react-native-webrtc` (`^145.3.3`) — real-time video/audio consultation media.
- **Native Calling / PushKit:** `expo-callkit-telecom` (`^0.5.0`) — iOS CallKit / VoIP push token & call presentation.
- **Push Notifications:** `expo-notifications` (`^0.32.17`) — Expo Push / APNs notification tokens and delivery.
- **Authentication:** `expo-apple-authentication` (`~8.0.8`), `expo-web-browser` (`~15.0.10`, used for Google OAuth PKCE browser handoff).
- **No third-party ad/tracking/analytics SDKs detected** in `artifacts/perfusion-mobile/package.json` (no Sentry, Crashlytics, Firebase Analytics, Mixpanel, Amplitude, Facebook SDK, or AdMob).

### Backend External Services Processing Mobile Data (`artifacts/api-server/src/services/`)
- **Supabase Storage** (`supabase-storage.ts`) — private clinical attachments, PDFs, reports, media.
- **Stream Video** (`stream-video.ts`) / **Daily.co** (rollback option) — video/audio consultation rooms.
- **Expo Push Service & Firebase Admin (FCM)** (`push-notifications.ts`) — push notifications.
- **Google OAuth 2.0 & Sign in with Apple** (`src/auth/`) — identity verification.
- **Resend / Nodemailer** — transactional emails (email verification, password recovery, account deletion verification codes).
- **Razorpay** — payment processing.
- **Twilio / Exotel / MSG91** — SMS / voice call masking / appointment reminders.

---

## 3. Encryption & Data Protection (Verifiable Implementation)

- **In Transit:**
  - **Verified:** Mobile API client (`artifacts/perfusion-mobile/hooks/useApi.ts`, lines 14–20) enforces `https://` (`https://${normalizedDomain}`, configured to `perfusionhealth.com` in `artifacts/perfusion-mobile/eas.json`). PDF preview WebView (`artifacts/perfusion-mobile/components/CaseFilePdfPreview.native.tsx`, line 16) restricts `originWhitelist` to `["https://*"]`.
  - **Verified:** `ITSAppUsesNonExemptEncryption` is set to `false` in `artifacts/perfusion-mobile/app.json` (line 22), indicating reliance on standard OS/HTTPS encryption only.
- **At Rest (On Device):**
  - **Verified:** Session cookies and device installation IDs are stored in iOS Keychain via `expo-secure-store` (`artifacts/perfusion-mobile/hooks/useApi.ts`, lines 32, 45, 58; `artifacts/perfusion-mobile/lib/push-device.ts`, lines 38, 47).
  - **Verified:** Non-sensitive UI flag (`FULL_SCREEN_ACCESS_PROMPTED_KEY`) uses `AsyncStorage` (`artifacts/perfusion-mobile/contexts/CallContext.tsx`, lines 148–150).
- **At Rest (Server / Database / Object Storage):**
  - **Verified in code:** Passwords are hashed server-side; clinical PDFs and Case File attachments are stored privately in Supabase Storage and served via short-lived signed URLs (`artifacts/api-server/src/services/supabase-storage.ts`); authenticated PHI API responses set `Cache-Control: private, no-store`.
  - **Unverified from repository:** Infrastructure-level disk/volume encryption settings on the live PostgreSQL host and Supabase Storage bucket (managed by Replit / Supabase cloud infrastructure).

---

## 4. Account & Data Deletion Support

- **Verified:** Users (`care_seeker` and `provider` roles) **can** submit a verified account-deletion request directly inside the iOS app:
  - **Navigation path:** Profile tab (`artifacts/perfusion-mobile/app/(tabs)/profile.tsx`, lines 440, 1077) → **Account deletion** (`artifacts/perfusion-mobile/app/account-deletion.tsx`).
  - **External Web URL (Apple Guideline 5.1.1(v)):** `https://perfusionhealth.com/account-deletion` (`artifacts/perfusion-web/src/App.tsx`, line 115; `artifacts/perfusion-web/src/pages/account-deletion.tsx`).
  - **Flow:** User enters account email → `POST /api/account-deletion/request-code` sends a 6-digit email verification code (10-minute expiry) → user checks explicit confirmation box and submits `POST /api/account-deletion` → Admin reviews and completes via `POST /api/admin/account-deletion/:id/complete` (`artifacts/api-server/src/routes/account-deletion.ts`, `artifacts/api-server/src/services/account-deletion.ts`).
  - **Retention Disclosure (In-App):** Explicitly informs users that submitting a request does not immediately close the account; upon completion, eligible login/contact info is removed while clinical Case Files, documents, chat, doctor identity, and required financial/audit records are retained per healthcare/legal obligations (`artifacts/perfusion-mobile/app/account-deletion.tsx`, line 95).

---

## 5. Information Inferred vs. Unavailable

- **Inferred from implementation:** Perfusion does not track users across third-party apps/websites for advertising (`NSUserTrackingUsageDescription` is absent; no ATT prompt or ad SDKs exist in mobile code). Note: `lib/legal/privacy-policy.json` Section 5 mentions Meta lead-form advertising for the *website/marketing* funnel while explicitly excluding patient clinical information.
- **Unavailable from repository:**
  - The exact App Store Connect **App Privacy** questionnaire answers submitted to Apple.
  - Whether Apple's review team flagged any privacy disclosure mismatch during Build 11 review.
  - Signed Data Processing Agreements (DPAs) / BAAs with Supabase, Stream, Resend, Twilio, Exotel, MSG91, or Razorpay.
