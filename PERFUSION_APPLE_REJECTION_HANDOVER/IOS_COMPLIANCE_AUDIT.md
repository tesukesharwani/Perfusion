# Perfusion iOS — App Store Compliance Audit (12 Core Areas)

**Audit Date:** 2026-12-16  
**Scope:** Current codebase (`feature/mobile-clinical-advisory` @ `4ebc8ae8413e4c1b42f1f3392365a5c8d567abc8`)  

---

## 1. Sign in with Apple (Guideline 4.8)
- **Verified in Code:** Native `AppleAuthenticationButton` (`artifacts/perfusion-mobile/components/AppleSignInButton.ios.tsx`) shown on iOS Login (`app/login.tsx`) and Register (`app/register.tsx`) when `AppleAuthentication.isAvailableAsync()` is true AND backend `/api/auth/apple/availability` returns `ios: true`. Backend (`artifacts/api-server/src/auth/apple-security.ts`, `apple-identity.ts`, `apple-routes.ts`) verifies RS256 JWKS, issuer, audience (`com.perfusion.workspace`), nonce, and PKCE single-use transactions.
- **Status / Risk:** **Not live-verified.** Production availability previously returned `ios: false` (Nov 14). Temporary `[apple-config-diagnostic]` logging remains in `apple-security.ts`. Apple Sign-In token revocation on account deletion is not implemented (`apple-sign-in-results.md` line 83).

## 2. Google Sign-In
- **Verified in Code:** Uses `expo-web-browser` PKCE browser handoff to backend Google OAuth with a 2-minute single-use PostgreSQL ticket (`artifacts/perfusion-mobile/contexts/AuthContext.tsx`, `app/login.tsx`). Reverse-linking guard prevents Google email matching from silently attaching to an Apple account (`artifacts/api-server/src/auth/routes.ts`).
- **Status:** Implemented and preserved.

## 3. Account Deletion (Guideline 5.1.1(v))
- **Verified in Code:** Accessible in-app via Profile tab (`app/(tabs)/profile.tsx` lines 440, 1077 → `app/account-deletion.tsx`) and on public Web (`https://perfusionhealth.com/account-deletion`). Uses 6-digit email OTP verification, explicit confirmation checkbox, clear clinical/legal retention notice, and Admin completion endpoint (`POST /api/admin/account-deletion/:id/complete`).
- **Status / Risk:** Implemented. Note that deletion is **request-based (reviewed by Admin)** rather than instant self-service erasure — this is legally justified for healthcare records, but Apple reviewers sometimes ask for clarification of timelines and what is erased vs. retained. Also, Sign in with Apple token revocation on completion is deferred.

## 4. Privacy Permissions & Permission Descriptions (Guideline 5.1.1)
- **Verified in Code (`artifacts/perfusion-mobile/app.json`):**
  - `NSCameraUsageDescription`: `"Perfusion uses the camera for secure video consultations and clinical file capture."`
  - `NSMicrophoneUsageDescription`: `"Perfusion uses the microphone for secure voice and video consultations."`
  - `NSUserNotificationsUsageDescription`: `"Perfusion sends consultation, Case File, and call notifications."`
  - `ITSAppUsesNonExemptEncryption`: `false`
- **Risk Flagged:** `expo-image-picker` is installed (`package.json` line 37) and used for clinical uploads, but `NSPhotoLibraryUsageDescription` is **not** explicitly declared in `app.json` `ios.infoPlist` or via an `expo-image-picker` plugin entry. `expo-location` (`~19.0.8`) is in `package.json` devDependencies but unused in code.

## 5. Health Information Handling (Guideline 5.1.3)
- **Verified in Code:** Inpatient clinical data (vitals, GCS, I/O, presenting complaints, reports, treatment charts, Clinical Advisories) is stored behind authenticated sessions, served with `Cache-Control: private, no-store`, and clinical files are stored privately in Supabase Storage accessed via signed links (`artifacts/api-server/src/services/supabase-storage.ts`). `lib/legal/privacy-policy.json` Section 3 explicitly bans using patient clinical info for advertising/marketing. No HealthKit (`NSHealthShareUsageDescription`) is used.

## 6. User Consent & Medical Disclaimers
- **Verified in Code:**
  - Server-enforced clickwrap **Healthcare Partner Platform Services Agreement `v2.1`** (`app/agreement.tsx`, `artifacts/api-server/src/services/agreement-text.ts`) blocks platform access until affirmatively accepted; stores Acceptance Record + async PDF.
  - Explicit medical disclaimers appear in-app above Clinical Advisories (`app/case-file/[bookingId].tsx` line 1293) and on generated Advisory & Lab PDFs (`prescription-pdf.ts` line 516, `report-processor.ts` line 294).

## 7. Camera & Microphone Permissions
- **Verified in Code:** Declared in `app.json` `ios.infoPlist`, `@config-plugins/react-native-webrtc`, and `./plugins/withSafeCallKit`. Used strictly for Stream Video consultations and clinical file capture.

## 8. Push Notifications
- **Verified in Code:** Standard notifications via `expo-notifications` (`/api/push/mobile-token`) and VoIP incoming calls via `expo-callkit-telecom` (PushKit / CallKit).
- **Risk Flagged:** Earlier mobile audit (`artifacts/perfusion-mobile/audit/REPORT.md`) noted repeated production push failures with `InvalidCredentials` and warned that `expo-callkit-telecom` podspec references `livekit-react-native-webrtc` while Stream uses its own WebRTC fork — requires real iOS device verification.

## 9. Video Consultation Functionality
- **Verified in Code:** Built on `@stream-io/video-react-native-sdk` (`^1.45.2`) + `@stream-io/react-native-webrtc` (`^145.3.3`) with custom `AVAudioSession` coordination plugin (`plugins/withCallAudioRouting.js`) and portrait-locked call UI (`app/call/[bookingId].tsx`).

## 10. App Functionality & Navigation (Guideline 2.1)
- **Verified in Code:** Expo Router stack + role-aware tabs (`Dashboard`, `Consultations`, `Bookings`, `Billing`, `Profile`), onboarding/approval/agreement/callback-device gates in `app/_layout.tsx`, and offline/slow-network banner added Dec 14 (`components/NetworkStatusBanner.tsx`).
- **Risk Flagged:** Guideline 2.1(a) rejection ("no consultations available") has no verified resolution in the repository; Apple reviewers need pre-configured, approved demo accounts with visible consultants and bookable slots (or clear empty/error states).

## 11. Login & Registration
- **Verified in Code:** Email/password login (`app/login.tsx`), registration (`app/register.tsx`), email verification (`app/verify-email.tsx`), password reset (`app/forgot-password.tsx`), Google Sign-In, Apple Sign-In (iOS, availability-gated), and post-signup profile completion (`app/complete-profile.tsx`) + admin approval gate (`app/account-status.tsx`).
- **Risk Flagged (Guideline 2.1 / Reviewer Access):** Because new accounts require **Admin approval** (`account-status.tsx`), an Apple reviewer who registers a fresh account (including via Sign in with Apple) will land on a pending-approval screen unless demo credentials or a documented review path are provided in App Store Connect App Review Information.

## 12. Subscription & Payment Flows (Guideline 3.1.1)
- **Verified in Code:** `artifacts/perfusion-mobile/app/(tabs)/billing.tsx` is **read-only** on mobile — displays invoices/payment history (for Care Seekers) and earnings entitlements (for Providers). There is **no Razorpay checkout, no external payment link, and no Apple In-App Purchase (StoreKit)** inside `artifacts/perfusion-mobile/`.
- **Inferred:** B2B hospital invoicing/entitlement settlement occurs off-app/via Admin, avoiding Guideline 3.1.1 digital-goods IAP conflicts, though reviewers may still ask how billing works if not explained in App Review Notes.
