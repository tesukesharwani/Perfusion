# Perfusion iOS — Apple App Store Rejection & Compliance Handover

**Audit Date:** 2026-12-16  
**Audit Mode:** Strict read-only forensic audit (zero source modifications, zero commits, zero deployments)  
**Active Branch / HEAD:** `feature/mobile-clinical-advisory` @ `4ebc8ae8413e4c1b42f1f3392365a5c8d567abc8`  
**Last Published Replit Checkpoint:** `d43b9413e640722066f4fadff632005cdfceee6d` (`2026-11-18 08:01:10 UTC`)

---

## Package Contents

| File | Purpose |
| :--- | :--- |
| `APPLE_REJECTION_HISTORY.md` | Chronological record of all Apple App Review issues, TestFlight crash investigations, and pre-publication compliance work found in repository records (clearly marking what original Apple rejection messages are missing) |
| `REJECTION_FIX_MATRIX.md` | Structured matrix mapping each Apple issue / compliance requirement → previous fix → exact files → Git commits → current codebase state → verification status |
| `IOS_COMPLIANCE_AUDIT.md` | Deep audit of all 12 core iOS App Review functional & compliance areas (Sign in with Apple, Google Sign-In, Account Deletion, Privacy Permissions, Health Data, Consent, Camera/Mic, Push, Video Calls, Navigation, Auth, Billing/IAP) |
| `GIT_CHANGE_HISTORY.md` | Exact commit hashes, authors, timestamps, file lists, and before/after diffs for iOS/Apple compliance work, plus the complete diff between the last published checkpoint (Nov 18) and current HEAD (Dec 16) |
| `REMAINING_ISSUES.md` | Incomplete fixes, implemented-but-unverified fixes, active config mismatches, potential App Review rejection risks, and published-vs-HEAD drift |

---

## Key Executive Takeaways

1. **Original Apple Resolution Center messages & Build 10 / Build 11 exact rejection letters are NOT in this repository.** Repository attachments document two specific Apple App Review issues by reference: **Guideline 2.1(a)** ("no consultations were available/displayed") and **Guideline 4.8** (Sign in with Apple alongside Google Sign-In), plus **Guideline 5.1.1(v)** (Account Deletion) and **iOS TestFlight login crash** work (Builds 2–4). No repository record mentions Build 10 or Build 11 by build number.
2. **Sign in with Apple (`18da8f54`, `6dcede9e`, `f8512b7c`) is implemented in code, but remains UNVERIFIED live on iOS/TestFlight:** Production `/api/auth/apple/availability` was reported returning `web: false, ios: false` as of Nov 14, temporary diagnostic `console.warn` statements in `artifacts/api-server/src/auth/apple-security.ts` were never removed, and no new iOS binary containing `expo-apple-authentication` has been confirmed built/verified on TestFlight.
3. **Guideline 2.1(a) ("no consultations available") has NO code fix committed** after the Nov 14 diagnosis request (`Pasted--PERFUSION-HEALTHCARE-APPLE-APP-REVIEW-GUIDELINE-2-1-a-_1794672097774.txt` and `Pasted-We-need-to-investigate-and-diagnose-Apple-s-App-Review-_1794674449241.txt` were read-only diagnosis requests).
4. **Account Deletion (`c8812485`) and Privacy Policy (`07214724`, `cc262a05`) are fully implemented** across mobile, web, and backend, though live App Store Connect acceptance has not been verified from repo records.
5. **Current HEAD (`4ebc8ae8`) diverges significantly from the last published checkpoint (`d43b9413`, Nov 18):** 52 files changed (including Phase 1 low-bandwidth optimizations on Dec 14) have **not** been published to production or built into an iOS binary.
