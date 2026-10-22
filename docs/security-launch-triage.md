# Launch security review

Review and approve one item at a time. This document is a plan, not an authorization to implement repairs.

## Numbered review list

1. **Admin password handling — postponed by the user.** Security recommendation, not an established store-rejection blocker. The Admin portal is used on Web, not Mobile. No repair or live account check is approved.
2. **Historical clinical-file privacy — reassess using the user's dummy-data clarification.** The user states the older consultations contained no real patients. Public dummy files alone are not evidence of a patient-data breach and do not justify urgent bulk migration for store submission. Current Case File uploads use private storage, but public legacy upload endpoints still exist; establish actual clinical usage before concluding future real-patient uploads are protected everywhere. No repair is approved.
3. **Upload-handler vulnerabilities — P1.** Plan a targeted Multer repair while preserving all upload paths.
4. **Spreadsheet-import vulnerabilities — P1.** Assess and contain the existing spreadsheet parser's risks.
5. **Web PDF-viewer vulnerability — P1 assessment.** Establish scripting-related applicability before selecting a compatible mitigation.
6. **Backend networking dependencies — P1 assessment.** Establish the relevant attack conditions before targeted updates.
7. **Orval generation warnings — P2.** Keep schema inputs trusted and plan controlled build-tool maintenance.
8. **Proxy trust/library warning — P2.** Assess configuration applicability and a compatible patch.
9. **Old copies and development-tool findings — P2.** Distinguish currently resolved release dependencies from stale or other-workspace copies.

Priorities are engineering launch recommendations, not guarantees about store-review outcomes. Findings not reproduced or rechecked in production must not be described as confirmed production exploits.

## Store-focused shortlist

This shortlist is distinct from the original security queue. General hardening is deferred unless evidence establishes a submission-policy failure or an actual risk to real users' data.

1. **Submission declarations:** Google Play Health apps declaration and Data safety; Apple App Privacy; accurate medical claims, applicable disclosures, developer identity and review information. Console completion has not been verified.
2. **Final binary permissions:** confirm permissions and usage descriptions in the submitted artifacts; justify calling/full-screen permissions and avoid unjustified broad media access. Location is blocked in source, not verified in a newly built artifact.
3. **Deletion and privacy resources:** in-app deletion entries, a public Web request page and login privacy link are present in source. Confirm deployment, submission links, realistic deletion timing and lawful retention disclosures; do not rebuild these features merely because a general checklist mentions them.
4. **Reviewer access and stability:** usable non-sensitive reviewer accounts, review instructions and accessible backend for the implemented role/device flow. No new functional tests or builds were performed in this triage.
5. **Release-format compatibility:** Play AAB/signing/target-API/native-library compatibility and Apple signing/SDK/privacy-manifest requirements remain unverified for the actual submission artifacts.
6. **Real clinical-data confidentiality:** distinguish historical dummy material from new clinical uploads. A remaining public helper or endpoint is not proof of a current patient-data exposure, but cannot be ignored if actual clinical documents still use it.

No final APK/AAB/IPA, live console configuration or production deletion flow was certified by this review.

## Item 1: proposed repair

### Current behavior

Server startup invokes database initialization. Its Admin initialization block creates a predetermined Admin if missing; otherwise it resets the matching account's password and overrides its verification/approval flags. Credential-bearing log statements accompany this behavior.

Normal login separately checks the password already stored in the database. The authenticated password-change endpoint checks the current password before replacing it.

### Proposed code scope — awaiting approval

- `artifacts/api-server/src/seed.ts`: remove automatic Admin creation/reset and its credential-bearing logging, fixed credentials, and imports used only by that block. Leave all non-Admin initialization unchanged.
- `artifacts/api-server/src/index.ts`: correct only the startup comment that currently promises Admin creation. Keep execution order and startup behavior unchanged.
- Do not change authentication handlers, permissions, session handling, database schema, Mobile, Web UI, calling, booking, or clinical records.

### Deployment and account safeguards

- Before deploying, establish through a separately authorized read-only check that a usable, active Admin account exists and that its current verification/approval status will allow access without startup overrides.
- Preserve all existing account records, password hashes, identifiers, roles, flags, and sessions in the code-repair step.
- If Admin access or recovery cannot be established, stop before deployment rather than automatically creating, promoting, reactivating, or resetting an account.
- A fresh/empty database will no longer receive a default Admin automatically. Secure first-Admin provisioning requires a separately approved one-time operation.
- After the unsafe initializer is removed from the running server, replace any previously exposed/default Admin password through a controlled account operation. Never put the password in chat, source code, or logs. Verify an accessible recovery channel rather than assuming the seeded account can receive email.
- Do not silently revoke all users' sessions. Any necessary Admin-session containment must be separately scoped and approved.
- Removing log statements does not erase historical logs; do not delete audit history or promise that earlier exposure has been undone.
- Do not restore credential-resetting code as a lockout workaround.

### Focused checks proposed for implementation

Review the diff to confirm no non-Admin initializer changed. Confirm startup cannot write Admin credentials or account-status flags, and that password comparison/change behavior remains untouched. Agree on any further execution checks before running them.
