# Apple sign-in implementation and verification

## Delivery status

Code implemented for Web and native iOS. Android Apple is intentionally hidden.
Not activated: all six Apple configuration keys were absent in development and
production presence checks. No Apple Developer Portal edits, production schema
updates, website publish, native build, TestFlight upload or App Store submission.
The checked production URL is recorded in the setup guide.

Read `apple-sign-in-audit.md` for the pre-change audit and
`apple-sign-in-setup.md` for exact Portal/environment/schema/release prerequisites.

## Automated checks

- 59 focused tests passed: 15 new Apple tests, 15 existing Web-auth tests
  (including one new reverse-linking regression), plus 29 existing native
  access/session/navigation checks.
- Apple tests use real synthetic RSA signatures, synthetic Apple network
  responses and isolated account/transaction stores. They cover issuer,
  audience, expiry, nonce, invalid signatures/algorithm, replay, expiry,
  PKCE/binding, malformed/unconfigured/cancelled requests, relay email,
  missing subsequent claims, inactive accounts, collisions and concurrent
  first creation, role/approval/profile/agreement destinations, native and Web
  successful sessions, and Web-only tracking.
- A real Express/express-session in-memory test confirms rejected cross-site
  callbacks do not overwrite the absent normal Lax cookie with an anonymous
  session. No global cookie policy changes.
- OpenAPI generation and shared-library TypeScript build succeeded.
- Scoped typechecks still report the pre-existing API 208 / Web 14 / Mobile 1
  errors. No additional file/error-code categories. Workspace check remains
  failing as at baseline; unrelated errors were not repaired.
- Normal Expo JavaScript/Hermes export succeeded for **iOS, Android and Web**.
  Native Apple module marker is present only in iOS output, absent from Android
  and Web outputs. This is not an installed-native build test.
- Historical Expo configuration introspection reported bundle ID `com.perfusion.mobile`,
  `usesAppleSignIn: true`, `com.apple.developer.applesignin: ["Default"]` and
  mixed localizations. No native directories were regenerated. A clean native
  build/provisioning check remains unverified. The current iOS Bundle ID was
  subsequently corrected to the confirmed existing App Store identity,
  `com.perfusion.workspace`; the checks above were not rerun as part of this
  documentation correction.
- API/Web/Mobile workflows start. Live development availability returns all false;
  unconfigured native submission returns 503. Diff whitespace check passes.

## Separate code review

Review identified two medium concerns:
1. Existing Google email matching could silently attach to a new Apple account.
   Addressed with an Apple-only guard and a reverse-direction regression test;
   the test also confirms old non-Apple linking remains unchanged.
2. Initial test set lacked a positive Web callback case. Added a full synthetic
   form-post success case covering trusted redirect, binding, code exchange,
   identity resolution, regenerated session, profile destination and Web tracking.

Those corrections were confirmed with focused tests, not a second review.

## Browser UI verification

One browser pass confirmed:
- With actual unconfigured availability, Apple is absent and Google/email/
  Forgot Password remain.
- With a **browser-only availability mock**, the Apple control is black/white,
  has an accessible label and measures 44px high at desktop and 390px width.
- One click makes one navigation to the configured start URL without credentials.
- Registration's Provider selection is passed only as `role=provider`.
- No page errors observed. Initial unauthenticated resource 401s and existing
  development warnings were not treated as successful authentication evidence.

No accounts or database records were created by the browser pass. Actual Apple
OAuth navigation was intercepted; it was not a live Apple sign-in test.
An additional code-level safeguard clears the pending social-navigation lock on
Back/Forward-cache restoration. This event was typechecked but not exercised by
the browser pass.

## Manual/real-device gaps

Portal grouping, key permissions, actual Apple form-post cookie delivery,
relay-email delivery, first/returning Apple login on an entitled installed iOS
binary and real Google/email/recovery/logout end-to-end regression scenarios
remain unverified. Follow the setup guide before enabling this in production.
Neither automated checks nor the implementation guarantee App Store approval.
Apple grant revocation when a deletion request is finally completed is a separate
follow-up; this task does not store long-lived Apple tokens or change deletion.

## Exact changed-file inventory

Backend:
- `artifacts/api-server/src/auth/apple-security.ts` — configuration validation,
  Apple JWT/code verification, durable transactions and bounded throttle.
- `artifacts/api-server/src/auth/apple-identity.ts` — conservative unique
  Apple-subject account resolution, missing-email/inactive/collision handling.
- `artifacts/api-server/src/auth/apple-routes.ts` — additive availability, Web
  OAuth and iOS challenge/credential routes; existing session and gate integration.
- `artifacts/api-server/src/auth/routes.ts` — register Apple routes, safe
  Apple-passwordless guidance, Apple-only reverse-linking protection.
- `artifacts/api-server/src/auth/apple.test.mjs` — isolated Apple tests.
- `artifacts/api-server/src/services/web-access-auth.test.mjs` — regression for
  reverse Google-to-Apple linking, preserving existing synthetic auth tests.
- `artifacts/api-server/package.json` — `jose` JWT verification/signing dependency.
- `lib/db/src/schema/models/auth.ts` — one nullable unique Apple subject; exclude
  it from generic insert input.

Website:
- `artifacts/perfusion-web/src/components/apple-sign-in.tsx` — availability-gated,
  accessible Apple button.
- `artifacts/perfusion-web/src/pages/login.tsx` — Apple entry, safe error guidance
  and shared submission guard.
- `artifacts/perfusion-web/src/pages/register.tsx` — Apple entry with selected role
  hint and shared submission guard.

Mobile:
- `artifacts/perfusion-mobile/components/AppleSignInButton.ios.tsx` — native,
  availability-checked Apple button.
- `artifacts/perfusion-mobile/components/AppleSignInButton.tsx` — no-button fallback
  for Android/browser.
- `artifacts/perfusion-mobile/lib/apple-authentication.ios.ts` — native credential
  request, nonce/state and silent cancellation.
- `artifacts/perfusion-mobile/lib/apple-authentication.ts` — non-iOS fallback with
  no native import.
- `artifacts/perfusion-mobile/contexts/AuthContext.tsx` — Apple-native credential
  exchange reusing session storage/publication; Apple-aware profile restoration.
- `artifacts/perfusion-mobile/app/login.tsx` — Apple option and shared submission
  guard; existing post-login destinations unchanged.
- `artifacts/perfusion-mobile/app/register.tsx` — Apple option, role hint and
  submission guard; existing email registration unchanged.
- `artifacts/perfusion-mobile/app/complete-profile.tsx` — preserve selected Provider
  role for a new Apple account; other users retain the prior default.
- `artifacts/perfusion-mobile/app.json` — iOS capability and Apple plugin only.
- `artifacts/perfusion-mobile/package.json` — SDK-54-compatible Apple package only.

Contracts/dependency resolution:
- `lib/api-spec/openapi.yaml` — new Apple endpoint contracts.
- `lib/api-client-react/src/generated/api.ts`
- `lib/api-client-react/src/generated/api.schemas.ts`
- `lib/api-zod/src/generated/api.ts`
- `lib/api-zod/src/generated/types/index.ts`
- `lib/api-zod/src/generated/types/appleNativeChallenge.ts`
- `lib/api-zod/src/generated/types/appleNativeChallengeRole.ts`
- `lib/api-zod/src/generated/types/appleNativeCredential.ts`
- `lib/api-zod/src/generated/types/appleWebCallback.ts`
- `lib/api-zod/src/generated/types/createAppleNativeChallenge200.ts`
- `lib/api-zod/src/generated/types/finishAppleNative200.ts`
- `lib/api-zod/src/generated/types/getAppleAvailability200.ts`
- `lib/api-zod/src/generated/types/startAppleWebParams.ts`
- `lib/api-zod/src/generated/types/startAppleWebRole.ts`
  — generated additive helpers/types for the new contracts.
- `pnpm-lock.yaml` — resolves only the two added direct dependencies.

Documentation:
- `artifacts/api-server/docs/apple-sign-in-audit.md` — pre-change evidence/risks.
- `artifacts/api-server/docs/apple-sign-in-setup.md` — manual configuration,
  release order and limitations.
- `artifacts/api-server/docs/apple-sign-in-results.md` — this report.
- `.agents/memory/MEMORY.md`
- `.agents/memory/apple-account-linking.md` — durable account-safety decision.

No calling, callback registration, booking, role permissions, password recovery,
global cookie policy, Expo SDK, native identifiers, Android configuration or
existing navigation gates were changed.
