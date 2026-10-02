# Perfusion mobile audit

Date: 2 October 2026. Scope: `artifacts/perfusion-mobile/` only.

## Result and verification boundary

Safe mobile fixes have been implemented without changing styles, colors, spacing,
layouts, icon choices, navigation structure, app identity, native dependencies,
backend contracts, or Expo/React Native versions. Additional error messages are
limited to previously silent failures.

**This is not a physical-device release certification.** Source inspection,
TypeScript, unit tests, production JavaScript exports and a signed-out mobile web
preview were verified. Native Maestro tests, authenticated interactive QA, actual
two-user WebRTC media, APK compilation and IPA compilation were NOT verified.
No new APK was requested or built.

## Application map and inspection coverage

Inspected the routes, components, contexts, hooks, API/storage helpers, native
plugins and build configuration before editing. The current application has 25
route/layout TSX files and 66 source files across app/components/contexts/hooks/lib/
plugins. Static searches identify 234 `onPress` bindings, 95 additional interaction
bindings and 74 direct API/request-helper call sites. These are source counts,
not a claim that every control was clicked or every API was exercised.

| Area | Routes / responsibilities |
|---|---|
| Startup/navigation | Root layout, tab layout, branded loading, fonts, route gates, notification links, persistent call layer, not-found route |
| Authentication/onboarding | Login, register, email verification, forgot password, set password, profile completion, account approval status |
| Seeker | Dashboard, new consultation/consultant portfolio/slot calendar/patient details/booking confirmation, booking detail, callback-device setup |
| Provider | Dashboard, availability/status/day windows, edit professional profile, consultation actions |
| Shared tabs | Dashboard, consultation listing/filtering, bookings, billing, profile |
| Clinical | Case File summary/patient information/vitals/I-O/GCS/messages/attachments/advisories; PDF preview and private signed downloads |
| Account | Seeker account editing, provider editing, change password, callback devices, help/support |
| Calls | Persistent call screen, incoming overlay, Stream media, native CallKit/Telecom, audio routing, PiP plugins, session-generation events |
| Infrastructure | Auth/theme/call contexts, TanStack Query, SecureStore session/installation identity, XHR SSE, polling, private media helpers, Expo/EAS/native plugins |

Principal journeys: launch → session/approval/profile/device gates → role dashboard;
seeker → consultant/eligible slot → clinical details → saved booking → Case File;
provider → availability → consultation → pause/resume/advisory; either role →
incoming/outgoing call → Stream media → minimize/end → Case File; profile →
edit/save/cancel/logout/re-login; password recovery → email code → verified recovery.

### Flow-by-flow inspection status

| Flow | What was inspected / checked | What remains unverified |
|---|---|---|
| Welcome/login/logout/re-login | Startup gates, persistence, email/Google paths, recovery state, cache cleanup, 401 vs network failure; login preview renders | Interactive approved-account login, Google return on installed app, offline startup, SecureStore/device behavior |
| Account | Name/hospital editing, save/cancel, validation, read-only email, provider auth refresh after save | Native keyboard, long forms, save/cancel assertions on both real roles |
| Seeker booking | Consultant/slot response contracts, IST date range, patient/clinical fields, comorbidities/past illness, confirmation and document retry | End-to-end live booking, double-tap under real latency, billing effects, slot conflict response |
| Provider | Availability status, day windows/day-off compatibility, optimistic rollback and pending ref; consultation navigation/status controls | Native availability changes, accept/decline requests and all interactive status transitions |
| Case File/chat | Booking-owned patient identity, hospital/provider labels, structured clinical fields, message display, draft race, upload lock, read-only capability gating | Real message reception, >100-message history, keyboard/list scroll position, role-switch rendering |
| Media | Image/document/video picker paths, validation, private URLs, original download, playback and PDF components | Native pickers, denied permissions, DICOM/DOC handling, large uploads, download/share targets |
| Calls both directions | Remote-only hook, local-ID exclusion, live-remote-track detection, generation matching, native/poll/SSE cleanup, routing ownership | Both phones actually seeing the other's video; ring/answer/decline/cancel races; native audio, push, Bluetooth and PiP |
| Advisory/PDF | Provider/seeker capabilities, booking linkage, signed record separation, upload/PDF link behavior | Live signature submission, immutable record/PDF generation, native PDF view/download |
| Schedule/lifecycle | Mobile consumption of server lifecycle, IST parsing, pause and exact 24-hour expiry through existing service tests | Native visible transitions as time passes, lifecycle actions involving both accounts |

## Bugs and reliability risks addressed

| Issue | Flow | Severity | Fix |
|---|---|---|---|
| QueryClient survived account changes; role-only booking keys could expose cached clinical data to another same-role account | Logout/re-login/dashboard | High | Cancel and clear queries/mutations on identity changes, expiration and logout; add user IDs to role-scoped booking keys; test late response rejection |
| Profile refresh treated any network/server failure as logout | Auth/account | High | Only explicit `/api/auth/user` 401 clears the authenticated session; transient errors retain an existing authenticated user |
| Late auth-refresh/device-directory results could overwrite logout state | Auth/device onboarding | High | Session epochs guard results; invalidate epoch before logout requests |
| Protected-request 401s did not initiate session revalidation | Session expiration | Medium | Mobile helper notifies Auth; generated-query explicit 401s and app foregrounding recheck the server-owned session |
| Ordinary helper and authentication requests had no deadline | Login/profile/HTTP | Medium | 30-second fetch deadline with caller cancellation; long-lived SSE is not routed through it |
| `Headers` objects/tuple arrays were lost by object-spreading request headers | API helper | Medium | Normalize with `Headers`; preserve supplied headers and session cookie |
| Incoming-call polling continued in the background; old-account responses lacked guards | Calls | High | Foreground-only polling, resume check, abort on cleanup, account epoch guards before publishing results |
| Native initialization depended on the entire user object | Calls/profile refresh | Medium | Depend on user ID/role, guard disposed native callbacks and handle rejected initialization |
| Case File query options failed the baseline TypeScript check | Case File | Medium | Supply the generated query key explicitly |
| Message success erased text entered during a previous pending send | Chat | Medium | Clear only the submitted draft; use a synchronous ref to block rapid duplicate sends |
| Chat send/vitals failures were not clearly shown | Chat/vitals | Medium | Preserve input and show the actual failure in the existing alert component |
| Attachment sending relied only on asynchronously updated React state | Chat upload | Medium | Synchronous in-flight ref prevents repeated-tap upload starts |
| Provider account edits did not refresh Auth's displayed name | Provider account/dashboard | Medium | Refresh the authenticated user after successful save, before returning |
| Production EAS profile did not explicitly declare the API domain | Native build configuration | High configuration risk | Match the existing preview/development profile's `EXPO_PUBLIC_DOMAIN`; project/signing identity unchanged |

Severity denotes the impact of the code path, not proof of an incident in a user's
account. The original EAS cloud environment may already have supplied its domain;
the fix removes reliance on that undeclared configuration.

## Performance improvements

| Problem | Change | Expected benefit |
|---|---|---|
| Selecting another date generated a new key for the same 30-day slot endpoint | Key uses consultant + actual IST start/end range; UI still selects locally | No redundant full-range fetch for each date selection; reopening still refreshes current availability |
| Hidden dashboard and Case File screens kept polling | Focus/foreground-aware enabled state and interval | Dashboard avoids its consultation/reminder timers when hidden; Case File avoids its four periodic query timers when hidden |
| Login/auth refresh awaited callback-device loading | Publish user and begin directory load non-blockingly; retain the existing directory gate | Auth resolution is not serially blocked by an additional HTTP round-trip; device requirements remain enforced |
| Native call bridge was re-registered after unrelated profile changes | Stable ID/role effect dependencies | Fewer native listener/token initialization cycles |
| Incoming polling ran while app backgrounded | Foreground gating and resume check | Avoids twelve periodic incoming-call checks per background minute; native push remains the background path |
| Font package main-entry imports pulled in unused variants | Weight-specific imports of the same files | Less exported data and asset processing without changing typography |

No measured device launch-time, frame-rate, battery or memory-use improvement is
claimed. Existing four Case File endpoints were retained: combining them or
deferring vital/advisory data requires a separate freshness/clinical-data review.
Dashboard list layout was not redesigned or converted to a different list type.

## App-size analysis and safe improvement

Real Metro source maps and export metadata were inspected. Before the
weight-specific font imports, Android exported 45 TTF assets; after, 25 remain.
The six Inter/Sora weights the UI uses are unchanged. Twenty unused Inter/Sora
variants were removed from the export, not deleted from installed packages.

| Measurement | Before font-import optimization | After |
|---|---:|---:|
| Android exported asset bytes | 11,026,588 | 5,834,420 |
| Exported TTF bytes | 10,757,928 | 5,565,760 |
| TTF asset count | 45 | 25 |
| Android Hermes bytecode bytes | 5,182,320 | 5,173,856 |
| Final iOS Hermes bytecode bytes | Not used as the size baseline | 5,166,652 |

**Measured reduction: 5,192,168 bytes (about 4.95 MiB) of uncompressed exported
assets, roughly 47% of this Android export's asset bytes.** The preceding baseline
was an intermediate audit export, not the previous released APK.
Android Hermes bytecode is approximately 4.93 MiB; iOS bytecode approximately
4.93 MiB. Source maps are diagnostic artifacts, not app-runtime assets.

This is NOT a measured APK/IPA reduction. Compression, native libraries, ABI
packaging and store delivery affect final sizes. No native artifact was compiled.

Source-map source-content totals show React Native, Stream, Reanimated, RxJS,
navigation and application code among the large groups; these are unminified
source totals, not exact compressed/native contributions.

Native/runtime dependencies were preserved. Potentially unused direct packages
(for example location/glass/symbol helpers) were not removed merely from absence
of app imports. NetInfo/WebRTC/CallKit/native plugins cannot be judged only by
JavaScript searches. Expo/React/React Native appear in both dependency sections
but resolve to single versions; duplicate declarations do not prove duplicate
native binaries.

The existing splash asset, branding images, ringtone and font files in use were
not recompressed or visually altered. Android Hermes is enabled; generated native
configuration has shrinking disabled and multiple ABIs. R8/resource shrinking and
ABI changes were deliberately not enabled without release/native-call validation.

## Tests and commands actually run

| Check | Result |
|---|---|
| Baseline mobile TypeScript | Failed: Case File query options missing required queryKey |
| Final `pnpm --filter @workspace/perfusion-mobile run typecheck` | PASS |
| `pnpm --filter @workspace/perfusion-mobile run test` | PASS: 16 new tests |
| `pnpm exec tsx --test artifacts/api-server/test/*.test.ts` | PASS: 25 existing tests; no backend edits |
| Production `expo export --platform android` | PASS: Metro + Hermes JavaScript export |
| Production `expo export --platform ios` | PASS: Metro + Hermes JavaScript export, not CocoaPods/Xcode |
| Final production `expo export --platform all --source-maps` | PASS: Android/iOS/web exports |
| `git diff --check` | PASS |
| Maestro YAML syntax / direct subflow references | PASS: 11 files; not Maestro schema or native execution |
| Mobile Expo workflow / signed-out 402×874 `/login` preview | Running; sign-in rendered without a fatal runtime error |
| Lint | NOT RUN: no configured mobile lint script/ESLint executable; whitespace checking is not lint |
| Maestro/device E2E | NOT RUN: CLI, adb and local device/emulator absent |
| Authenticated browser interactions | NOT RUN: testing helper rejects its testing kind; no local Playwright runtime available |
| APK/IPA/native release compilation | NOT RUN: no configured local Android SDK/device or macOS/Xcode; no cloud build initiated |

New tests cover five HTTP timeout/cancellation/error cases, three HeadersInit
forms, absent cookie, actual QueryClient cache/mutation clearing, late query
completion, draft preservation, listener disposal and three remote participant/
track-selection cases.

Existing tests cover availability/paused dates, clinical field separation,
patient comorbidities, IST slots and exact 24-hour expiry, call recipient scoping
and reminder behavior. These are service/unit tests, not signed-in UI assertions.
The remote selection tests use synthetic tracks. They do not prove real media
negotiation, remote track arrival or native rendering.

Two fresh root-route screenshot captures showed an empty startup/redirect frame,
although later browser logs showed authentication/login rendering. The direct
`/login` capture rendered correctly. This does not establish cold-start latency
or prove root-route startup on a device. Expo Go logs also showed missing native
WebRTC and unsupported Android remote notifications; this app requires its
custom development/release build, not Expo Go, for those capabilities.

### Maestro coverage added

Eight native flows and shared role-login/logout helpers are under `.maestro/`:
auth/launch/persistence/recovery navigation; seeker booking; provider availability;
Case File/chat/vitals; account save/restore/cancel; advisory navigation; schedule/
status fixtures; caller cancellation.

They are authored and source-reviewed, **not device-calibrated or executed**.
The accompanying README documents parameters, disposable accounts, writes, native
permissions, fixture requirements and limits. No passwords are stored in the suite.
The login helpers preserve installation identity so they do not invalidate a
seeker's callback-device registration. Signed-advisory submission is deliberately
not included in the default smoke flow because it creates an immutable record.
Scheduled/paused/completed fixtures check display, not elapsed time or real
status transitions.

## Remaining risks and physical-device checklist

### High-priority release checks

1. **Both real call directions, two phones:** ensure the large stage on each phone
   displays the other user, with an actually live remote video track. Verify local
   preview separately. Then voice-only, voice→video, video→voice/camera off, mute,
   speaker/Bluetooth/earpiece, minimize/PiP, screen lock and repeated calls.
2. **Native call/push:** background and killed-app ringing, Android full-screen
   access refusal, notification permission denial, accept/decline/cancel races,
   stale-generation terminal push, token/account changes and process restart.
3. **Observed push warning:** available production logs contained repeated mobile
   callback-reminder push failures with `InvalidCredentials`. No credential was
   read or changed, and the failing configuration/root cause was not investigated
   here. Do not assume native push works because an export passes.
4. **iOS WebRTC compatibility:** installed CallKit's podspec depends on
   `livekit-react-native-webrtc`, whereas Stream uses its own WebRTC fork. JavaScript
   export success cannot validate those pods or concurrent native audio ownership.
   Do not add a second WebRTC fork speculatively.
5. **Auth/privacy:** logout then another same-role account, network loss during
   profile refresh, foreground session expiry, stale notification deep links,
   SecureStore failure, callback-device directory failure and Google handoff.

### Clinical and user-flow checks

6. Booking with every required clinical field; comorbidities and past illness;
   slot conflict and IST midnight; retry document upload without duplicating the
   saved booking; repeated taps with a slow network.
7. Provider availability status/day windows/paused dates, accept/decline and
   pause/resume across two accounts; exact scheduled-start and 24-hour end behavior.
8. Case File both roles: booking-owned patient/hospital/provider details, long
   messages, rapid sends, images, files, private signed links and read-only records.
   **Known limit retained:** message loading requests the latest 100 items and
   does not load `nextCursor`; longer conversation history needs a pagination
   change and clinical-history regression testing.
9. Native media picker cancellation/permission refusal, ≤2-minute video boundary,
   oversized files (25 MB ordinary, 75 MB video), slow upload, unplayable original/
   MP4 fallback, playback/download sharing, long lists and keyboard behavior.
10. Clinical Advisory provider-only writes, provisional diagnosis/clinical detail
    association, signed follow-ups, attached documents, PDF generation, verified
    private view/download and failure retry. Never test on a real patient merely
    to create a signed record.
11. Account name/hospital edits, read-only email, validation, save/cancel, provider
    identity refresh and photo/document operations on both installed roles.
12. Fresh APK native launch/crash check and size measurement; first frame, font
    load, SecureStore/auth, callback gate, permissions, slow/offline network,
    and low-memory/background process restoration.

### Deliberately retained/deferred behavior

- Latest-100 chat-history limit; native/signed-in interaction coverage above.
- Some screen mutations still rely on React-state pending flags; only the verified
  chat/upload duplicate-start paths were hardened here. Every repeated-tap path is
  not certified.
- Generated fetcher and multipart uploads retain their separate request semantics;
  the new ordinary-fetch deadline is not a blanket timeout for every request.
- Long-lived native SSE retains incremental XHR and its existing reconnect logic;
  no speculative transport rewrite or backend contract change was made.
- App-wide notification polling, large-list rendering and native dependency
  removals need separate device measurements rather than speculative changes.
- On initial offline launch no authenticated user has yet been resolved; this
  patch preserves the stored cookie but does not add a new offline dashboard.

## Conclusion

The verified code-level fixes and export-size improvement are complete.
The mobile UI's style definitions and used font/icon choices remain unchanged.
The next APK should still be treated as a test release until the native,
authenticated, two-phone and clinical/PDF checks above have actually passed.