# Seeker mobile access

## What “Recorded” means

The Android/iOS client received a successful backend-confirmed active Seeker
session, published the account in its authentication context, and the backend
successfully processed the client's acknowledgment. This includes verification,
profile-completion, rejected/pending approval and other setup screens. It does
not mean Dashboard entry, completed onboarding, consultation use, or app installation.

Password login, native Google ticket exchange, registration, and successful
session restoration use the shared account-publication flow. Recovery-code
verification is excluded. Successful password-change or “Skip for Now”
completion acknowledges the already established account. Authenticated refreshes
during provisional recovery cannot record evidence, even after restarting the app
or after the recovery password-change permission expires.

## Storage and authorization

`seeker_mobile_access` contains only the account ID (primary key / user foreign
key) and `first_observed_at` (`timestamptz NOT NULL DEFAULT now()`). Startup creates
the table additively. There is no historical backfill or change to `users`.
An atomic `ON CONFLICT DO NOTHING` insert preserves the first recorded timestamp
across devices, reinstallations, logout/login and concurrent requests.

`POST /api/auth/mobile-access` accepts no target ID or client time. It derives the
active account from the session, requires a Seeker, excludes provisional recovery,
and requires matching native client declaration and session identity under the
existing client policy. Older sessions without a client classification may
establish native identity using that policy. A stored Web session cannot switch
to native through a new request header. Success is an empty HTTP 204 response,
whether newly inserted or previously present, with no timestamp.

Only the existing active-Admin-protected `GET /api/admin/users` adds
`firstMobileAccessAt`. Its responses are not cacheable. Auth/profile payloads and
user-update allowlists do not contain this field. No feature-specific passwords,
cookies, tokens, device identifiers, IP addresses or individual login history are
stored or logged. Delivery deduplication is memory-only.

## Admin location and interpretation

**Admin → User Management → Mobile access**:

- Seeker with evidence: **Recorded**, with first-observed date and time.
- Seeker without evidence: **No access recorded**.
- Other current roles: **Not applicable**.

The API serializes UTC instants with a `Z` suffix. The Admin display explicitly
converts to **IST (UTC+05:30)**, independent of the administrator's browser zone.
The explanation above the existing table describes the historical and Dashboard
limitations. Search, role filters, editing, activation and role actions remain.
Changing an account's role does not erase its private evidence; only current
Seekers have evidence displayed.

## Rollout and limitations

- Both the backend change and an updated mobile release are required after merge.
  No publishing, production migration or mobile release was performed here.
- Existing app versions do not send the acknowledgment. Historical access remains
  unknown; sessions, push tokens and callback-device records are not evidence.
- Tracking is independent of push permission/token collection and callback-device
  registration. It adds no mobile UI, login wait, onboarding gate or navigation.
- Delivery is best effort and bounded to 15 seconds. The client deduplicates
  in-flight and successful acknowledgments per account in memory. Failed
  delivery is retried on a later successful authenticated refresh (including the
  existing foreground refresh), not on a new timer or persistent offline queue.
  Closing the app before delivery can leave no evidence until a later refresh.
- A request binds the accepted account's cookie and checks account/session epoch
  after the asynchronous cookie read. Tracking is also suspended during
  credential writes, before the replacement account has been published.
  Late completion cannot mark a different
  account as acknowledged. An already dispatched valid request may finish after
  logout; it still describes the previously accepted session.
- Client platform headers and stored client type are operational declarations,
  **not app attestation**. A custom client that can authenticate can imitate them.
- The first timestamp is when the server first accepted an acknowledgment,
  not the exact moment of login, install or navigation.

## Local verification

Focused automated coverage executes real AuthContext methods with synthetic
native IO, the acknowledgment handler and actual Admin guard, the delivery/race
helper, and the Admin User Management render with synthetic users. An isolated
disposable PostgreSQL schema verifies concurrent and repeated inserts preserve
one timestamp and only two columns.

Commands:

```sh
pnpm --filter @workspace/api-spec run codegen
pnpm exec tsx --test artifacts/api-server/src/services/mobile-access.test.ts \
  artifacts/api-server/src/services/mobile-access.integration.test.ts \
  artifacts/api-server/src/services/client-policy.test.ts
node --test artifacts/perfusion-mobile/test/mobile-access*.test.mjs \
  artifacts/perfusion-mobile/test/navigation-startup.test.mjs
node --test artifacts/perfusion-web/test/mobile-access.test.mjs
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/perfusion-mobile run typecheck
pnpm --filter @workspace/perfusion-web run typecheck
# From artifacts/perfusion-mobile:
CI=1 pnpm exec expo export --platform ios --platform android \
  --output-dir generated-artifacts/mobile-access-export
```

Shared library generation/type checking and both native JS/Hermes exports pass.
Artifact-wide type checks encounter existing unrelated errors: the unmodified
baseline has 208 backend errors, one mobile attachment typing error, and 15 Web
errors. This work introduces no new backend/mobile errors and removes the
existing Admin User Management model-name shadowing error.

The API and Web workflows build/start, and unauthenticated requests to both the
acknowledgment and Admin user list return 401. The browser screenshot of the
protected Admin route displays sign-in as expected; the signed-in Admin UI was
not browser-verified. Its evidence states, time conversion and existing controls
were checked by a synthetic render test instead. Native IO is simulated in the
AuthContext tests; no physical Android/iOS device or installed-release test was
performed.
