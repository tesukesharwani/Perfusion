# Perfusion iOS — Missing Information Requiring App Store Connect or Previous Developer Access

**Audit Date:** 2026-12-16  
**Purpose:** Explicit checklist of every App Store item that **cannot** be retrieved from this repository and must be obtained directly from **App Store Connect**, **Apple Developer Portal**, **Replit Support / Expo Launch**, or the **previous developer**.

---

## 1. App Store Connect Listing & Metadata (Unavailable in Repo)

- [ ] **App Store Subtitle** (30 chars)
- [ ] **Promotional Text** & **Full App Store Description**
- [ ] **Keywords** (100-character search field)
- [ ] **Primary & Secondary App Categories**
- [ ] **Age Rating** & Content Rights declarations
- [ ] **Support URL**, **Marketing URL**, **Privacy Policy URL**, and **EULA / Terms URL** entered in App Store Connect
- [ ] **Copyright string** & **Availability / Pricing** (countries/territories)
- [ ] **Public App Store URL & Final App Store ID** (the TestFlight crash report shows Adam ID `6827076355`, but confirm the live App Store Connect App ID and URL before setting `APP_STORE_URL` / `APP_STORE_ID` in production env)

---

## 2. Rejected Build 11 Provenance & Apple Review History (Unavailable in Repo)

- [ ] **Exact Git Commit SHA** used to build iOS Version `1.0.0` (Build `11`) *(see `BUILD_11_SOURCE_COMMIT_REPORT.md` — workspace `@perfusion` EAS projects contain 0 iOS builds, and Replit Expo Launch project `3f159649-e75f-4525-93ec-54cca1d07317` is not readable via workspace `EXPO_TOKEN`)*
- [ ] **Exact Bundle Identifier of Build 11** in App Store Connect (`com.perfusion.workspace` vs. `com.perfusion.mobile`)
- [ ] **EAS / Expo Launch Build ID** and **Build Creation / Upload Timestamp** for Build 11
- [ ] **Original `.xcarchive` / `.ipa`** and Hermes source maps (`main.jsbundle.map`) if archived outside Replit
- [ ] **Complete Apple App Review Rejection History & Resolution Center Messages** (exact guideline citations, screenshots/videos from Apple reviewers, and reviewer demo account credentials used in App Review Information)

---

## 3. App Store Visual Assets (Unavailable in Repo)

- [ ] **Official iPhone App Store Screenshots** (6.9" / 6.7" / 6.5" / 5.5" sets actually uploaded to App Store Connect)
- [ ] **iPad Screenshots** (if any were uploaded)
- [ ] **App Store Preview Videos** (if any were uploaded)

---

## 4. App Privacy Questionnaire & Compliance Declarations (Unavailable in Repo)

- [ ] **Submitted App Store Connect "App Privacy" Nutrition Label Answers** (data types collected, linked to identity, tracking declarations)
- [ ] **Export Compliance Questionnaire** history in App Store Connect (beyond `ITSAppUsesNonExemptEncryption: false` in `app.json`)
- [ ] **Healthcare / Regulated Medical App Declarations** or documentation provided to Apple App Review (e.g., proof of hospital/doctor B2B entity, CIN registration, regulatory standing)

---

## 5. Apple Developer Portal, Signing & Cloud Credentials (Unavailable in Repo)

> **Security Note:** Transfer all credentials securely outside Git and chat.

- [ ] **Apple Developer Account / Team Membership & Admin Transfer** (Team ID, Account Holder, App Store Connect Admin access)
- [ ] **Distribution Certificates (`.p12` + passphrase)** and **App Store / Ad-Hoc Provisioning Profiles** for `com.perfusion.workspace` *(repo's `artifacts/perfusion-mobile/ios/certs/profile.mobileprovision` is 0 bytes)*
- [ ] **Sign in with Apple Configuration** in Apple Developer Portal:
  - Primary App ID (`com.perfusion.workspace`) capability status
  - Web Services ID (`APPLE_SERVICE_ID`), Key ID (`APPLE_KEY_ID`), `.p8` key (`APPLE_PRIVATE_KEY`), and Private Email Relay domain verification
- [ ] **APNs Authentication Key (`.p8`)** & **VoIP Services Certificate** (PushKit for CallKit incoming calls)
- [ ] **Production Secret Values** for `IOS_APP_TEAM_ID`, `APP_STORE_URL`, `APP_STORE_ID`, and the six `APPLE_*` secrets
- [ ] **Expo / EAS Account Ownership** (decide whether future iOS builds stay on Replit Expo Launch project `3f159649-e75f-4525-93ec-54cca1d07317` or migrate to the new developer team's own EAS / Xcode pipeline)
