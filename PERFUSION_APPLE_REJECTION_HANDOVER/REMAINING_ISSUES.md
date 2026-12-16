# Perfusion iOS — Remaining Issues, Unverified Fixes & App Review Risks

**Audit Date:** 2026-12-16  

---

## 1. Fixes Started But Not Completed

1. **Sign in with Apple Activation & Temporary Diagnostic Cleanup (`artifacts/api-server/src/auth/apple-security.ts`):**
   - Commit `f8512b7c` (Nov 14) added temporary `[apple-config-diagnostic]` `console.warn` statements to diagnose why production `/api/auth/apple/availability` returned `{"web":false,"ios":false,...}`.
   - Those temporary warnings are **still in HEAD** and must be removed once the six `APPLE_*` production secrets and Apple Developer Portal setup are verified working.
2. **Guideline 2.1(a) — Consultation Visibility During App Review:**
   - Investigated via two read-only prompts on Nov 14 (`Pasted--PERFUSION-HEALTHCARE-APPLE-APP-REVIEW-GUIDELINE-2-1-a-_1794672097774.txt`, `Pasted-We-need-to-investigate-and-diagnose-Apple-s-App-Review-_1794674449241.txt`), which noted that failed consultation API requests could display `"No consultations found"` instead of an error, and that reviewers may not have visible consultants/slots.
   - **No code fix or reviewer-account workflow fix was committed.**
3. **Apple Sign-In Token Revocation on Account Deletion:**
   - Explicitly deferred in `artifacts/api-server/docs/apple-sign-in-results.md` (line 83). Apple Guideline 5.1.1(v) expects apps using Sign in with Apple to revoke the user's Sign in with Apple token via Apple's `/auth/revoke` endpoint upon account deletion.

---

## 2. Fixes Implemented But Not Live-Verified

1. **Native iOS Sign in with Apple (`18da8f54`, `6dcede9e`):**
   - Verified only with synthetic RSA unit tests and Expo JS export; **never verified on a signed iOS TestFlight binary** with real Apple Developer Portal entitlements (`com.perfusion.workspace`) and live production `/api/auth/apple/availability` returning `ios: true`.
2. **Phase 1 Low-Bandwidth Mobile Changes (`63db061d`–`ebe6734c`, Dec 14):**
   - Verified via unit tests in development only; never built into an iOS binary or tested on a physical iPhone/iPad.
3. **iOS Native Push & CallKit/WebRTC Coexistence:**
   - `artifacts/perfusion-mobile/audit/REPORT.md` flags unverified iOS VoIP push delivery and warns that `expo-callkit-telecom` depends on `livekit-react-native-webrtc` while Stream uses `@stream-io/react-native-webrtc`.

---

## 3. Configuration Mismatches & Potential App Review Rejection Risks

| Priority | Risk / Mismatch | Evidence & Impact |
| :---: | :--- | :--- |
| **High** | **Missing `NSPhotoLibraryUsageDescription` in `app.json`** | `expo-image-picker` is installed (`package.json` line 37) and used for clinical media uploads, but `app.json` declares only Camera, Microphone, and Notifications usage strings. iOS may crash or Apple may reject if photo library access is triggered without a usage description. |
| **High** | **Universal Links Bundle ID Mismatch (`platform-access.ts` line 4)** | `artifacts/api-server/src/services/platform-access.ts` hardcodes `const BUNDLE_ID = "com.perfusion.mobile"` in `/.well-known/apple-app-site-association`, while `app.json` and Apple Sign-In use `com.perfusion.workspace`. |
| **High** | **Admin Approval Gate vs. Apple Reviewer Sign-Up (Guideline 2.1)** | New registrations (including Sign in with Apple) land on a pending-approval screen (`app/account-status.tsx`). Without pre-approved Care Seeker & Provider reviewer accounts and clear instructions in App Review Notes, Apple reviewers cannot test core consultation features. |
| **Medium** | **Unused `expo-location` Package in `package.json` (line 40)** | Not imported anywhere in code, but unused native packages can trigger unnecessary native module linking or App Store static-analysis privacy flags. |
| **Medium** | **No Public Unauthenticated Terms of Use URL** | Terms (`Healthcare Partner Platform Services Agreement v2.1`) are only reachable after login at `/agreement`. Confirm whether App Store Connect uses Apple's Standard EULA or add a public `/terms` page. |
| **Medium** | **Workspace Typecheck & Stale Git Branches** | Pre-existing TypeScript errors exist across the monorepo (baseline noted in `apple-sign-in-audit.md`: API 208, Web 14, Mobile 1). `main` and `origin/feature/mobile-clinical-advisory` are months behind `feature/mobile-clinical-advisory` HEAD. |

---

## 4. Differences Between Current Code (`HEAD`) and Last Published Checkpoint (`d43b9413`, Nov 18)

- **52 files changed (+2,587 / -105 lines)** since the last production publish on 2026-11-18:
  - Backend compression, conditional ETag, cursor pagination, and provider billing summary fixes (Dec 14).
  - Mobile offline/network banner, adaptive polling, booking image optimization, and paginated consultations/billing (Dec 14).
  - Handover/audit reports (Dec 16).
- **Before generating the next iOS App Store build**, the next developer team must decide whether to cut the release from the Nov 18 published baseline (plus targeted Apple fixes) or test and publish the Dec 14 Phase 1 mobile/backend changes together.
