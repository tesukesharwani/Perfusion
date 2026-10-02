# Provider callback-device selector fix

## Root cause

The root mobile layout mounted `MissedCallsNotice` on every approved account
screen outside a call. Its collapsed panel was still 78% wide and always said
"Missed calls", obscuring the Dashboard header. This was a separate inbox, not
callback-device selection or shared selector state.

The Dashboard bell was disabled for providers and only opened seeker callback
confirmation reminders. Existing callback contact registration/assignment was
seeker-only and per consultation. Both mobile and web callers relied on that
assignment for provider-to-seeker calls, but seeker-to-provider calls were
account-wide. No persisted provider ringing choice existed.

## Focused fix

- Provider bell opens a compact, dismissible callback-device modal.
- Its devices come from the account's existing native push registrations,
  deduplicated by installation ID. No invented devices, phone numbers or tokens
  appear in the menu. The current registered installation is "This device";
  other installations have platform-based labels.
- The checked choice is server-owned and persists across restarts, logout and
  token replacement. Save failure preserves the existing choice. Rapid repeated
  taps are guarded; loading, empty, retry and unavailable-choice states are explicit.
- The menu closes after save, outside tap, close, Android back or leaving Dashboard.
- Missed-call history remains available through Account, with its existing
  read/open-consultation behavior. It is no longer mounted globally.
- Seeker booking-owned assignments and Dashboard confirmation reminders are
  unchanged.

## Ringing connection

`PUT /api/profile/ringing-devices` validates ownership against registered native
push installations and writes one provider account preference. An active
incoming/accepted call prevents moving that preference to another phone.

On a seeker-to-provider ring request the existing call handler resolves that
preference into the existing `recipientInstallationId` session field. Existing
SSE/web-push filtering reuses that target; native push token lookup and incoming
polling now honor it in both directions. Answer and decline also reject another
installation. Mobile sends its installation ID for provider events and native/
in-app answer/decline, as it already did for seekers.

No Stream room/media code, audio-routing implementation or native SDK was
replaced. Selection applies to new calls, not an already active session.

Providers that have never selected a device retain legacy account-wide ringing
until they choose. Once chosen, a missing/removed push registration produces an
explicit error; it never silently rings another phone.

## Files changed

### Mobile
- `app/(tabs)/index.tsx`: connect only the provider bell to the new control.
- `components/CallbackDeviceControl.tsx`: real device menu, saved choice and
  loading/error/dismissal/duplicate-tap handling, using existing colors/fonts/tokens.
- `app/_layout.tsx`: remove global missed-call mounting, not CSS hiding.
- `components/MissedCallsNotice.tsx`: normal Account control with dismissible history;
  scoped, focus-aware querying and close-on-navigation.
- `app/(tabs)/profile.tsx`: retain the inbox in Account with this installation ID.
- `contexts/CallContext.tsx`: provider installation ID for SSE and answer/decline.
- `.maestro/flows/09-provider-callback-device.yaml` and `.maestro/README.md`:
  selection/restart/missed-history regression flow and real-device prerequisites.

### Necessary shared/backend changes
- `lib/db/src/schema/models/auth.ts`: one nullable provider account preference.
- `lib/api-spec/openapi.yaml`: list/select contracts; generated React Query and
  Zod files under `lib/api-client-react/src/generated/` and
  `lib/api-zod/src/generated/` regenerated from the spec.
- `src/services/provider-ringing-devices.ts`: existing registration lookup,
  owned atomic selection and unavailable-target handling.
- `src/services/call-installation-routing.ts`: common target/filter rules.
- `src/routes/routes.ts`: authenticated provider list/select endpoints, resolve
  target during ring, enforce matching installation during answer/decline.
- `src/storage.ts`: targeted incoming polling without account-wide fallback.
- `src/services/mobile-call-push.ts`: honor selected provider installation in
  native push lookup.
- `test/provider-ringing-devices.test.ts` and `test/mobile-call-push.test.ts`:
  routing, persistence lookup, ownership, failure and SQL-filter regression tests.

Backend changes were necessary: the original APIs refused provider callback
registration and intentionally broadcast provider incoming calls. No web source,
seeker-directory schema, phone routing, app identity or signing change was made.

## Verification and rollout

- Shared API generation/library typecheck: passed.
- Mobile TypeScript: passed.
- Mobile regression tests: 16 passed.
- Server tests: 33 passed, including 8 new routing/selection cases.
- Backend bundle build: passed.
- Android production JavaScript/Hermes export: passed; this is not an installable APK.
- Running backend list/select endpoints reject unauthenticated requests with HTTP 401.
- Backend full TypeScript: NOT clean; 203 existing baseline errors, 203 after
  these changes, no new diagnostics in the baseline comparison.
- Maestro selection/restart flow: authored, NOT executed on a device.
- Signed-in selector visuals and native ring delivery still require device QA.

The nullable database column was added to DEVELOPMENT only. No production data
or configuration was changed and no APK was built. The backend and additive
schema must be published before an updated APK pointed at the production API can
use the selector. Publish-time managed database migration is the production path;
no startup migration was added.

Manual check: use an updated seeker phone and two updated provider phones.
Select provider phone A, call from the seeker and ensure only A rings through
foreground, background and locked-screen paths. Select B and repeat. Check answer,
decline, persistence after restart/re-login, unavailable selected phone, one-device
and empty-device accounts, popup dismissal and missed-call history in Account.
Actual notification delivery also depends on valid existing push credentials and
OS permissions; those were not changed by this fix.