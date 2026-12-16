# Perfusion iOS — Apple App Review Rejection History

**Audit Date:** 2026-12-16  
**Evidence Standard:** Only issues explicitly evidenced in repository files, commit history, or attached task records are listed. Original Apple App Store Connect Resolution Center messages are **not** stored in this repository.

---

## 1. Verified Apple App Review & Pre-Submission Records Found in Repository

### A. Guideline 2.1(a) — App Completeness ("No consultations available/displayed")
- **Status of Original Apple Message:** **Unavailable verbatim** (referenced in two collaborator diagnostic prompts attached to the workspace).
- **Verified Evidence:**
  - `attached_assets/Pasted--PERFUSION-HEALTHCARE-APPLE-APP-REVIEW-GUIDELINE-2-1-a-_1794672097774.txt` (2026-11-14): *"We need to investigate the SECOND issue raised by Apple during the App Store review of the Perfusion Healthcare iOS application. Apple raised an issue under App Review Guideline 2.1(a). The reviewer reported that no consultations were available/displayed while evaluating the application."*
  - `attached_assets/Pasted-We-need-to-investigate-and-diagnose-Apple-s-App-Review-_1794674449241.txt` (2026-11-14): *"We need to investigate and diagnose Apple's App Review rejection under Guideline 2.1(a)... A previous investigation found that when the consultation API request fails, the app may display 'No consultations found' instead of showing an error."*
- **What Happened Next:** Both prompts were strictly **READ-ONLY diagnosis requests**. Git history shows **zero** code commits fixing consultation error-state display or App Review test data after 2026-11-14.

### B. Guideline 4.8 — Login Services (Sign in with Apple alongside Google Sign-In)
- **Status of Original Apple Message:** **Unavailable verbatim**; inferred as the **FIRST** Apple App Review issue based on `Pasted--PERFUSION-HEALTHCARE-APPLE-APP-REVIEW-GUIDELINE-2-1-a-_1794672097774.txt` calling 2.1(a) *"the SECOND issue raised by Apple"* on the exact same day (2026-11-14) as the Sign in with Apple rollout prompts, and earlier pre-publication audit `attached_assets/Pasted--PERFUSION-PRE-PUBLICATION-AUDIT-AND-STORE-READINESS-VE_1792569623719.txt` (line 71: *"Assess Apple's App Review Guideline 4.8 against the actual login model and applicable exceptions"*).
- **Verified Evidence:**
  - `artifacts/api-server/docs/apple-sign-in-audit.md` (baseline: not implemented)
  - `artifacts/api-server/docs/apple-sign-in-setup.md` & `apple-sign-in-results.md` (2026-11-14)
  - `attached_assets/Pasted--COMPLETE-PRODUCTION-TASK-FIX-AND-ENABLE-APPLE-SIGN-IN-_1794676451717.txt` (2026-11-14): confirms backend `/api/auth/apple/availability` was deployed but returning `{"web":false,"ios":false,"android":false,"webStartUrl":null}` due to backend Apple configuration validation failure.

### C. Guideline 5.1.1(v) — Account Deletion & Privacy Policy Compliance
- **Status of Original Apple Message:** **Proactive pre-publication compliance work** (no specific Apple rejection letter for 5.1.1(v) is recorded in the repo).
- **Verified Evidence:**
  - `attached_assets/Pasted--Perfusion-Pre-Publication-Audit-Prompt-3-Account-Delet_1792589478860.txt` (2026-10-21)
  - `attached_assets/Pasted--Perfusion-Pre-Publication-Audit-Prompt-4-Privacy-Polic_1792588609642.txt` (2026-10-21)
  - Implemented in commits `07214724` (Privacy Policy, 2026-10-11), `c8812485` (Account Deletion, 2026-10-21), and `cc262a05` (Privacy Policy updates, 2026-10-22).

### D. iOS TestFlight Release Crash on Login (Builds 2, 3, 4 — Pre-App-Store Stability)
- **Verified Evidence:**
  - `attached_assets/crash_report_1793030259250.ips` (2026-10-26, TestFlight Build `2`, `com.perfusion.workspace`, `EXC_BAD_ACCESS / SIGSEGV` in Hermes `hermesBuiltinArraySpread`).
  - `attached_assets/Pasted-TASK-Target-platform-MOBILE-ONLY-iOS-behavior-Perfusion_1793088339481.txt` (Build 3) and `..._1793090705287.txt` (Build 4) traced crash to `expo-callkit-telecom` initialization / login path.
  - `attached_assets/Pasted-Use-Power-mode-The-production-configuration-has-now-bee_1793124887373.txt` (2026-10-27): confirms *"The approved iOS crash fix is confirmed working in TestFlight, and diagnostics have now been disabled"* (commit `19dacce1` on 2026-10-27 18:12:44 UTC).

### E. Developer Code of Conduct / Guideline 5.6.1 Reference
- **Verified Evidence:** `attached_assets/Pasted-Developer-Code-of-Conduct-Please-treat-everyone-with-re_1797003322879.txt` (2026-12-11) — pasted excerpt of Apple's Developer Code of Conduct & Guideline 5.6.1. No context in the repo indicates whether Apple cited 5.6.1 in a rejection.

---

## 2. Unknown / Unverified Rejection History

The following items are **NOT** present in the repository and must be retrieved from **App Store Connect → Resolution Center**:

- **Build 10 and Build 11 records:** Zero mentions of Build 10 or Build 11 exist anywhere in repository docs, commit messages, or attached assets (outside the user's current audit requests).
- **Guideline 4.0 (Design) or Guideline 5.1 (Privacy) specific Apple rejection messages:** No Apple rejection notices citing Guideline 4.0 or 5.1 exist in this repository.
- **Exact text, timestamps, and screenshots of Apple's rejection notices** for every submission round.
- **Any external developer team fixes** referenced in `attached_assets/Pasted-We-are-currently-taking-assistance-from-an-external-dev_1796827382272.txt` (2026-12-09) — no external commits have been pushed to this workspace repository.
