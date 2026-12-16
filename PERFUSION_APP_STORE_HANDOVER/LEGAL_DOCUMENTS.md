# Perfusion iOS — Privacy Policy, Terms & Legal Documents Inventory

**Audit Date:** 2026-12-16  
**Audit Mode:** Read-only inventory of legal texts, consent flows, medical disclaimers, and public URLs  

---

## 1. Verified Legal Documents & In-App / Web Locations

| Document / Screen | Version / Date | Exact Repository File Path(s) | Live / In-App Route & URL |
| :--- | :--- | :--- | :--- |
| **Privacy Policy** (canonical JSON source shared by Web & Mobile) | Effective: `12 October 2026`; Last updated: `22 October 2026` | `lib/legal/privacy-policy.json` | **Public Web URL:** `https://perfusionhealth.com/privacy-policy` (`artifacts/perfusion-web/src/App.tsx` line 114, `src/pages/privacy-policy.tsx`)<br>**Mobile Route:** `/privacy-policy` (`artifacts/perfusion-mobile/app/privacy-policy.tsx`, linked from `login.tsx` line 362; accessible without login) |
| **Healthcare Partner Platform Services Agreement** (Terms & Conditions / Clickwrap Agreement) | Version `v2.1` | `artifacts/api-server/src/services/agreement-text.ts` (lines 1–193); PDF generator: `artifacts/api-server/src/services/agreement-pdf.ts` | **Web Gate:** `/agreement` (`artifacts/perfusion-web/src/pages/agreement.tsx`, `components/agreement-gate.tsx`)<br>**Mobile Gate:** `/agreement` (`artifacts/perfusion-mobile/app/agreement.tsx`, enforced via `requiresAgreement` from `/api/auth/user`) |
| **Account Deletion Request & Retention Policy Screen** | Current | **Mobile:** `artifacts/perfusion-mobile/app/account-deletion.tsx`<br>**Web:** `artifacts/perfusion-web/src/pages/account-deletion.tsx` & `components/account-deletion-request-form.tsx`<br>**Backend:** `artifacts/api-server/src/routes/account-deletion.ts` & `services/account-deletion.ts` | **Public Web URL:** `https://perfusionhealth.com/account-deletion` (`artifacts/perfusion-web/src/App.tsx` line 115)<br>**Mobile Route:** `/account-deletion` (linked from Profile tab `app/(tabs)/profile.tsx` lines 440, 1077) |
| **Medical Disclaimer — Clinical Advisory Trail (In-App)** | Current | `artifacts/perfusion-mobile/app/case-file/[bookingId].tsx` (lines 1293–1295) | Displayed directly above the Clinical Advisory trail in every Case File: *"This Clinical Advisory reflects clinical opinion and support provided by Perfusion's consulting physician to the treating team. Treatment and prescribing responsibility remains with the treating physicians at the treating hospital."* |
| **Medical Disclaimer — Clinical Advisory PDF** | Current | `artifacts/api-server/src/services/prescription-pdf.ts` (lines 513–526) | Embedded in every generated Clinical Advisory PDF under **Legal & Consent Declaration**: states the document is a specialist clinical opinion (advisory only, not a prescription or treatment order), treating hospital physicians retain prescribing/treatment responsibility, and it does not replace emergency care. |
| **Medical Disclaimer — Lab / Diagnostic Report PDF** | Current | `artifacts/api-server/src/services/report-processor.ts` (lines 291–316) | Embedded on processed lab report PDFs: states Perfusion acts as a logistics and accessibility partner and does not modify diagnostic values, interpretations, or clinical comments issued by the provider laboratory. |
| **Legal Entity & Contact Information** | Current | `lib/legal/privacy-policy.json` (lines 53–57), `artifacts/api-server/src/services/agreement-text.ts` (lines 3–4) | **Entity:** Perfusion Healthcare Private Limited (CIN: `U86900CT2026PTC020133`)<br>**Address:** House No. 45, Sunder Nagar, Rajendra Nagar, Raipur - 492001, Chhattisgarh, India<br>**Privacy Email:** `mail@perfusionhealth.in`<br>**Website:** `https://perfusionhealth.com` |

---

## 2. Consent & Legal Gate Mechanics (Verified)

1. **Clickwrap Electronic Acceptance (`v2.1`):**
   - Server-owned version and text (`AGREEMENT_VERSION = "v2.1"` in `agreement-text.ts`).
   - Users must affirmatively accept the Healthcare Partner Platform Services Agreement before accessing the authenticated platform (`agreement-gate.tsx` on Web; `_layout.tsx` + `agreement.tsx` on Mobile).
   - Server records an Acceptance Record (Healthcare Partner name, authorized representative name/designation, IST timestamp, IP address) and generates a signed PDF asynchronously (`agreement-pdf.ts`, line 185 confirms patient informed consent obligation and Privacy Policy binding).
   - Legal basis cited in agreement text: Section 10A of the Information Technology Act, 2000 and Indian Contract Act, 1872.
2. **Account Deletion Explicit Confirmation:**
   - Requires verified email 6-digit OTP plus an unchecked-by-default explicit confirmation checkbox (`artifacts/perfusion-mobile/app/account-deletion.tsx`, lines 170–181).
3. **Reference Source Docs in `attached_assets/`:**
   - `attached_assets/Perfusion_Privacy_Policy_1791744788903.docx` (source Word document for Privacy Policy)
   - `attached_assets/Clickwrap_Agreement_Perfusion_Healthcare_v2_1780288955113.docx` (source Word document for Clickwrap Agreement)

---

## 3. Information Inferred vs. Unavailable

- **Inferred from implementation:** There is **no separate public unauthenticated `/terms` or `/terms-of-service` web page** — the Terms & Conditions are delivered as the authenticated clickwrap `/agreement` screen (`Healthcare Partner Platform Services Agreement v2.1`). If Apple requires a publicly reachable Terms of Use / EULA URL in App Store Connect (outside login), the next team should confirm whether Apple's Standard EULA is used or publish a public `/terms` route.
- **Unavailable from repository:**
  - Exact **Privacy Policy URL** and **EULA / Terms URL** currently entered in App Store Connect.
  - Any App Store privacy/compliance review documents or legal correspondence submitted to Apple outside this repository.
  - Whether `https://perfusionhealth.com/privacy-policy` and `https://perfusionhealth.com/account-deletion` have been verified live by Apple reviewers.
