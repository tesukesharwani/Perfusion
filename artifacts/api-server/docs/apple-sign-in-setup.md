# Apple sign-in setup and release checklist

## Current behavior

- Website login/registration: an Apple-branded black button appears beside the
  existing Google options **only when server configuration is valid**. Registration
  uses the role selected in the existing form as a hint, not a permission grant.
- iOS: a native Apple button appears on sign-in/registration only when both the
  device and backend support it. New Apple accounts complete the existing
  professional profile and approval flow; existing approval, agreement and
  callback-device gates continue to apply.
- Android: no Apple button. Google and email/password remain available. Apple
  browser auth on Android is intentionally not enabled; it would need its own
  validated state/callback/PKCE ticket flow, not reuse Google's namespace.
- Mobile browser preview: no native Apple imports/button.
- No silent Apple account linking: a verified-email collision directs the person
  to their existing sign-in method. A private-relay address cannot identify an
  existing account at another email. Account-linking settings are not included.
  Google email matching also refuses to silently attach to an Apple account;
  existing Google-linked users still resolve by their Google identity first.
- Returning Apple sign-ins match verified subject and keep saved names/email,
  even when Apple omits those claims. A new account requires a verified token
  email; no invented address. The normal password-reset flow can set a password
  after proving control of the saved email, without widening recovery rules.

## Apple Developer Portal — manual setup, not performed

Verified deployment metadata at implementation:
primary `https://perfusionhealth.com`, also `https://www.perfusionhealth.com` and
`https://perfusionhealth.replit.app`. Canonicalize this Apple flow to the primary.
Do not register a Replit preview domain.

1. In Certificates, Identifiers & Profiles, open the existing explicit App ID
   **com.perfusion.workspace**. Enable **Sign in with Apple** and configure it as the
   primary App ID for this sign-in group. Do not create a new bundle identifier.
2. Create/select a **Services ID** for the separate website. Its actual identifier
   must be chosen/confirmed in the Portal; none is invented by this implementation.
   Enable Sign in with Apple and associate it with the primary App ID above.
   This grouping is required for intended cross-client Apple identity consistency.
   Never reconcile different subjects by guessing matching email addresses.
3. Under the Services ID's Web Authentication Configuration, use:
   - Domain: **perfusionhealth.com**
   - Return URL: **https://perfusionhealth.com/api/auth/apple/callback**
   Register additional domains only if you deliberately use them; this
   implementation starts and finishes web Apple auth at the configured primary
   origin, even if a visitor begins on `www`.
4. Create/select a Sign in with Apple key associated with that primary App ID.
   Record the Team ID and Key ID. Keep the downloaded `.p8` private.
5. If sending verification/recovery email to `privaterelay.appleid.com`, register
   and authenticate the actual sending domains/addresses in Apple's Private Email
   Relay configuration. Receiving Apple identity does not itself configure email
   delivery. Test relay delivery before relying on password recovery there.

## Backend environment

Supply private material only through workspace/deployment Secrets, never chat,
source, app.json, EXPO_PUBLIC_* or a browser bundle:

| Name | Value |
| --- | --- |
| APPLE_TEAM_ID | Actual 10-character Apple Developer Team ID |
| APPLE_KEY_ID | Actual 10-character Sign in with Apple Key ID |
| APPLE_PRIVATE_KEY | Matching PKCS#8 `.p8` contents (real newlines or escaped `\n`) |
| APPLE_IOS_CLIENT_ID | `com.perfusion.workspace` |
| APPLE_SERVICE_ID | Actual registered Services ID from step 2 |
| APPLE_REDIRECT_URI | `https://perfusionhealth.com/api/auth/apple/callback` |

The first four enable iOS. Both final values are needed for Web. Missing/invalid
configuration hides the relevant option and new endpoints fail closed. Config is
loaded at server startup, so restart/republish after changing it. Availability
does not prove the Portal/key permissions are correct.

## Schema and release order

The sole identity addition is nullable unique `users.apple_subject varchar(255)`
in `lib/db/src/schema/models/auth.ts`; existing rows remain null. One-use Apple
transactions use namespaced rows in the existing `sessions` table with five-minute
expiry. No new transaction schema, startup DDL or production-migration script.

Development received only the additive column/unique constraint. For the managed
production database, use the normal Publish schema diff: confirm it contains only
the intended nullable Apple column/unique constraint. **Do not force Drizzle push
or accept unrelated truncation/drop/rename operations.** If a deployment instead
uses an external database, stop and confirm its documented migration process;
managed Publish cannot migrate an external database.

Release order:
1. Complete Portal configuration and Secrets.
2. Publish the additive schema before/with the API that selects the new field.
   Check the generated schema diff, then publish API/website together.
3. New iOS binary with `expo-apple-authentication ~8.0.8`, plugin and
   `ios.usesAppleSignIn: true`, signed with the matching capability/provisioning.
   A website publish/OTA update alone cannot add the native capability.
4. Verify on TestFlight with a real Apple account before App Store review.
   No build, TestFlight upload or public release was performed in this task.
5. Android does not require a new release for the website change; do not enable an
   Apple option in the existing Android app.

## Security boundaries and limitations

Server verifies RS256 Apple signatures via Apple's fixed JWKS URL, issuer,
per-platform audience, expiry, age and transaction nonce. Native authorization
code exchange is also verified and must identify the same subject/nonce.
Transactions are single-use, five-minute, DB-backed; native transactions are bound
to an app-generated PKCE verifier. Web uses code exchange and a separate
`__Host-perfusion-apple` Secure/HTTP-only/SameSite=None/path=/ cookie binding; the
normal SameSite=Lax session policy stays unchanged. Success regenerates the normal
session; recovery state is not carried across. No credentials in deep links.

The IP throttle is bounded and per server worker (30 attempts/15 minutes), not a
distributed global limit. Transactions remain atomic across workers. Browsers
blocking the binding cookie fail safely rather than bypassing it. A second web
start in the same browser invalidates the earlier binding. Apple request
cancellation is silent; no account/session is created.

## Required real-environment checks

Use dedicated test accounts, never real patient data:
- Web first/returning sign-in, both selected roles, sign-out and restoration.
- iOS standalone/TestFlight first/returning/cancelled sign-in and restoration.
- Relay address and recovery-email delivery.
- Existing email collision, inactive account, pending/rejected approval, complete
  profile, required agreement and Seeker callback-device setup.
- Existing Google Web/native, email login, registration, recovery and logout.
- Backend at primary domain receives Apple's form POST with binding cookie;
  repeat/expired/wrong-binding requests cannot create a session.
- Android and browser preview remain free of native Apple modules.

Synthetic tests cannot validate Portal settings, cookie delivery from Apple's
actual domain, installed capability, relay delivery or App Store approval.
