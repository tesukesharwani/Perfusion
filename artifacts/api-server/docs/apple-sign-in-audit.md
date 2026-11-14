# Apple sign-in baseline audit

## Pre-change finding: C — not implemented

Before this task, repository searches found no Apple identity, verifier, routes,
native package/plugin or Apple capability. This is source evidence, not a claim
about an installed app or Apple Developer Portal.

The shared backend uses Express/PostgreSQL cookie sessions (`auth/index.ts`),
Passport Google and email/password (`auth/routes.ts`). Users have an optional
Google identity, nullable password, verified-email flag, role and approval status.
Google currently links an existing matching verified email automatically; this
task preserves that behavior for existing non-Apple accounts. Apple will not copy
that linking policy; a targeted guard also prevents the reverse Google-email
match from silently attaching to a newly created Apple account.

Registration verifies email, then requires approval. Federated new users complete
professional details before approval. Approved accounts pass the existing
agreement gates. Mobile additionally handles callback-device onboarding. Normal
authentication publishes the account via AuthContext's existing session-response
path and SecureStore cookie handling. Restoration uses `/api/auth/user`; logout
unregisters push tokens before destroying the normal session. Recovery consumes
an emailed code and uses a restricted recovery window; Google password setup is
separate. None of these flows will be replaced.

Google native auth uses a fixed custom-scheme callback with a two-minute,
single-use PostgreSQL ticket bound to an app-generated PKCE verifier, not provider
tokens. Apple iOS will instead use native Apple credentials, a server-issued
nonce and a PKCE-bound single-use transaction. Android Apple will stay hidden:
an untested second browser handoff is not needed to preserve existing Android.

## Configuration evidence

- Expo SDK ~54.0.37, React Native 0.81.5; installed compatibility manifest selects
  expo-apple-authentication ~8.0.8. The original audit observed the checked-in iOS
  ID `com.perfusion.mobile`; the subsequently confirmed existing App Store Connect
  Bundle ID and Apple Developer App ID are `com.perfusion.workspace`.
- Six proposed APPLE_* keys were absent in the workspace when audited. No secret
  values were read. Portal configuration remains unverified.
- Deployment metadata returned public primary `https://perfusionhealth.com`;
  additional URLs `https://www.perfusionhealth.com` and
  `https://perfusionhealth.replit.app`. Use the primary origin, not proxy headers.
- Global session cookie is HTTP-only, production Secure, SameSite=Lax. Do not
  weaken it for Apple's cross-site form POST.

## Baseline checks before editing

- Existing synthetic Web-auth/access tests: 14 passed.
- Workspace typecheck already failed (including unrelated React type conflicts in
  mockup-sandbox). Scoped baseline: API 208 TypeScript errors, Web 14, Mobile 1.
  Logs captured outside source under `/tmp/apple-baseline-*.log`; these counts
  are not acceptance criteria or permission for unrelated cleanup.

## Regression risks and safeguards

1. Accidental account merge: resolve only verified Apple subject. A matching email
   on an unlinked account returns existing-sign-in guidance, not a second account.
   A relay address cannot identify an old account under another email.
2. Duplicate concurrent accounts: unique nullable Apple identity and existing
   unique email; conflict resolution rereads subject and never links by email.
3. Cross-site callback loses session: separate Secure/HttpOnly/SameSite=None
   browser binding cookie plus durable one-use transaction; normal cookies stay
   unchanged. Regenerate a normal session only after verification.
4. Replay/audience confusion: Apple JWKS signature, fixed issuer, RS256, explicit
   per-platform audience, expiry, nonce, one-use transaction and bounded inputs.
5. Existing authentication breakage: additive endpoints; retain Google, password,
   recovery, permissions and navigation gates. Do not modify call/device logic.
6. Incomplete setup: server availability gating hides Apple controls. No secret
   enters a client bundle; Android and browser preview never import native Apple.
7. Schema rollout: nullable additive column/index only; never force Drizzle push
   or accept unrelated table truncation. Roll out schema before backend.
8. Returning Apple responses omit name/email: keep saved profile unchanged; new
   users without a verified token email cannot be created with fake addresses.

Automated checks cannot establish Apple Portal correctness or installed-device
success. Report those separately and require a new iOS binary for the capability.
