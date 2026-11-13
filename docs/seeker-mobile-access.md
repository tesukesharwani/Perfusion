# Account access sources

## Evidence and event boundaries

Tracking applies to the existing `care_seeker`, `provider` (including doctors),
and `admin` roles. It is an account-level observation, not installation analytics.

- **Joined** remains `users.created_at`. Account creation/defaults, authentication,
  roles, security gates, navigation and all unrelated behavior are unchanged.
- **Native access** means the Android/iOS client published a backend-confirmed
  active account and the server accepted its acknowledgment. Existing password
  login, Google ticket exchange, registration, restoration and authenticated
  refresh publications trigger the helper. Verification, profile, approval and
  other setup screens count. This is not proof of Dashboard entry or onboarding.
- **Web access** means a successful password session save, non-native Google
  browser session save for an active supported account, or a successful active
  `/api/auth/user` response for an established Web session. This includes session
  restoration/access, **not an exact login time**.
- Provisional recovery is excluded, including expired recovery permission.
  Native recovery completion (password change or explicit continue) acknowledges
  the established account through the existing publication helper. Web completion
  can be observed on the next existing successful account fetch.
- Failed authentication, failed session saves, unauthenticated/missing/inactive
  accounts and unknown native platform declarations do not count. The native
  Google **browser handoff** creates only a native exchange ticket; it does not
  record Web access. Native access is acknowledged after native publication.

## Private additive persistence

Startup's existing `ensureMobileAccessSchema` creates an additional **account_access**
table idempotently. It has:

| Column | Meaning |
| --- | --- |
| `user_id` | Primary key, users foreign key with cascading deletion |
| `first_android_at` | Nullable independent first Android observation |
| `first_ios_at` | Nullable independent first iOS observation |
| `latest_at` | Required latest newly observed access time |
| `latest_source` | Required checked value: android, ios or web |

All times are `timestamptz`; the database generates them using the statement's
server time. A single upsert preserves earliest platform observations with
`LEAST`, advances latest using `GREATEST`, and updates latest's source only when
that same incoming timestamp is newer. Ties preserve the existing source.
Delayed/concurrent writes cannot regress latest or associate it with the wrong
source. No event log, device identifier, fingerprint, IP or credential is added.

The existing **seeker_mobile_access** table, its two columns and historical
timestamps are retained untouched. New observations write only the generic
table. Nothing is copied/backfilled from legacy first evidence into latest.
No inference is made from sessions, push tokens, callback devices or creation.

The authorized Admin list joins both tables for all returned account IDs,
including accounts whose roles have changed. `firstMobileAccessAt` remains
compatible and becomes the earliest of the three mobile observations.
`legacyMobileAccessAt` is separately exposed as **Platform unknown (legacy)**,
even when a later Android/iOS observation exists. `firstAndroidAccessAt` and
`firstIosAccessAt` remain independent; `latestAccessAt` and `latestAccessSource`
come only from new generic records.

## Request, privacy and failure safeguards

`POST /api/auth/mobile-access` accepts no body/query parameters. It derives the
active account from the authenticated session, validates the supported role,
excludes recovery and requires `X-Mobile-Client: 1`, a known `X-Client-Type`,
and matching session classification. Existing classification policy may establish
the platform for an older unclassified session; an established Web session cannot
be changed into native by a new header. Clients cannot select another account,
timestamp or arbitrary source. Success is empty HTTP 204 with `no-store`;
tracking outages return retryable 503 without changing authentication.

Web writes use only the existing `clientType: web` classification, never user-agent
guessing. Explicit native/unknown client declarations, provisional recovery and
marked native Google handoffs are excluded. The helper captures the confirmed
session identity before asynchronous lookups and verifies the active account.
It runs best effort without waiting for storage; failure does not change
authentication outcomes, session mutation, response bodies or redirects.
There is no additional Web request or polling.

Only active authorized administrators can read these values, through the
existing `GET /api/admin/users` response (`no-store`). The broadly serialized user
model, auth/profile payloads, update inputs and `users` schema stay unchanged.
Missing records are not silently treated as a tracking storage outage: list read
failures retain the existing error response.

## Admin display

**Admin → User Management** retains all search, role filters and actions, with:

1. **Joined**: original creation instant, now displayed with date and time.
2. **First recorded mobile access**: each available independent platform first,
   earliest first; historical evidence explicitly says platform unknown.
3. **Latest recorded access**: Android, iOS or Web with the latest observation.

All three use **IST (UTC+05:30)** explicitly, regardless of browser timezone.
Missing evidence says **Not recorded**; this means absence of evidence, never
“never accessed” or “not applicable.” A legacy-only account has a known first
mobile observation but no invented latest observation.

## Delivery, rollout and limits

- Native delivery remains nonblocking, independent of push/callback permissions.
  Existing publication/refresh triggers coalesce in-flight work and deduplicate
  successful delivery for **30 seconds per current account/session epoch**.
  A new authenticated session can send immediately. No lifetime suppression,
  timer, polling, persistent flag or offline queue is introduced. Only one recent
  success is kept in memory; failures retry on a later existing accepted refresh.
- The existing 15-second request timeout remains. Latest may lag while no refresh
  occurs, and triggers inside the sample window may not be reflected until a
  later one. Closing the app/offline delivery may leave no evidence.
- Cookie-read, credential-write, account-switch and late-completion guards remain.
  An already dispatched valid acknowledgment can finish after logout, describing
  the previously accepted session. No data from the new account is substituted.
- Cached Web account data (currently up to five minutes) generates no request
  and therefore no new observation. Latest is not continuous activity tracking.
- Both the backend rollout and updated native releases are needed for all-role,
  repeated native tracking. Older versions may send only their existing
  Seeker acknowledgment, once per runtime; some versions send none.
- Android/iOS are authenticated **client declarations**, not app attestation or
  proof of Google Play/App Store installation.
- This task does not publish, build an installed release or alter production.

## Files and local verification

Persistence/guards/Admin augmentation: `artifacts/api-server/src/services/mobile-access.ts`.
The existing startup call in `src/index.ts` also creates the additive generic table.
Successful Web/native route wiring: `artifacts/api-server/src/auth/routes.ts`.
Bounded native delivery: `artifacts/perfusion-mobile/lib/mobile-access.ts`;
the existing `contexts/AuthContext.tsx` publication/cookie guards remain unchanged.
Admin columns: `artifacts/perfusion-web/src/pages/admin/users.tsx`.
Admin-only contract: `lib/api-spec/openapi.yaml` and regenerated React/Zod outputs.
No changes are needed to `storage.ts`, auth user creation or the public DB model.

```sh
# Independently validate OpenAPI before codegen (generator clears old outputs).
pnpm --filter @workspace/api-spec run codegen
pnpm exec tsx --test artifacts/api-server/src/services/mobile-access*.test.ts \
  artifacts/api-server/src/services/client-policy.test.ts
node --test artifacts/api-server/src/services/web-access-auth.test.mjs
node --test artifacts/perfusion-mobile/test/mobile-access*.test.mjs \
  artifacts/perfusion-mobile/test/navigation-startup.test.mjs \
  artifacts/perfusion-web/test/mobile-access.test.mjs
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/perfusion-mobile run typecheck
pnpm --filter @workspace/perfusion-web run typecheck
```

Tests execute real route branches, native AuthContext methods, guards/helpers
and an Admin render with synthetic IO; the PostgreSQL integration test uses a
disposable isolated schema and verifies concurrency/delayed writes without
touching application accounts. These are not installed-device tests. The signed-in
Admin page cannot be browser-verified with an unauthenticated screenshot; synthetic
rendering verifies its evidence states, timestamps and existing controls instead.

### Results for this change

- **66 focused checks passed** across the backend helper/guard, database,
  client-policy, Web auth routes, native helper/AuthContext, navigation and Admin
  render suites. No installed device or real external Google roundtrip was used.
- Independent OpenAPI validation passed before codegen; codegen and its shared
  library type check passed.
- Affected artifact type checks were run before and after. Existing failures
  remain: **208 API, 1 Mobile, 14 Web**; there are **no new diagnostics** after
  normalizing shifted line numbers. Initial counts were 208 / 2 / 24; generation
  resolved the pre-existing missing generated-export diagnostics. No unrelated
  type-check cleanup was attempted.
- Expo SDK **54.0.37**, React Native **0.81.5** and existing configuration,
  dependencies and lockfile were retained. Android and iOS JavaScript/Hermes
  exports passed using:
  `CI=1 pnpm exec expo export --platform ios --platform android --output-dir generated-artifacts/account-access-export`
  from the mobile artifact. Generated files stay in its ignored output directory;
  this is not an installed native build, Expo Go check or store release.
- API and Web workflows restarted successfully and served requests. Anonymous
  acknowledgment/Admin-list requests both returned **401**. The protected Admin
  screenshot showed the expected sign-in page, not the signed-in table.
