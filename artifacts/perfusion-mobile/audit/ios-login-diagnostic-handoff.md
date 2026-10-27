# Phone-only iOS Release login diagnostics

## Prepared, not device-verified

The requester approved local diagnostic persistence and a diagnostic-only
recovery/export screen after confirming that Mac/device Console capture was
unavailable. This expands the original no-UI/no-persistence diagnostic scope.
It is not a crash fix. No tests, builds, publishing, or reproduction attempts
were performed as part of this change; the requester performs device testing.

## What the requester does

1. Use the existing **Replit Publish → iOS** path to build the prepared source,
   after these changes have been merged into the main project. Nothing here
   automatically starts a build or submits an app.
2. Confirm the cloud build includes the diagnostic source-map retention step
   described below. If that step fails or its artifacts cannot be retrieved,
   return the build information first; do not keep uploading/reproducing blindly.
3. Install the resulting iOS build through the existing TestFlight process.
   This build is for troubleshooting, not a normal public release.
4. On launch, it shows **Login troubleshooting**, before restoring a session.
   If a previous log exists, use **Share saved log** first.
5. Choose **Start new capture and open app**. This explicitly replaces the
   previous log, then mounts the ordinary auth/navigation tree. Try login once.
   If already signed in, sign out normally, then sign in once. Do not uninstall
   the app after the crash: uninstalling deletes its private saved log.
6. If it crashes, reopen it. The troubleshooting screen appears before
   automatic sign-in, allowing retrieval even if session restoration would crash.
   Choose **Share saved log → Save to Files**, then attach that file in the chat.
   Do not start another capture before saving the old one.

The file is named **perfusion-ios-login.jsonl**. Return it with the TestFlight
version/build number and whether login crashed or succeeded. If available,
also return the matching Apple `.ips` report, but that report alone does not
include custom breadcrumbs. Do not send passwords, screenshots of clinical
records, or unrelated files.

**Continue without replacing saved log** opens the normal app without starting
recording or changing the existing saved file. A storage/share failure does not
block this action. Cancelling the share sheet is not proof that a file was saved.

## Safeguards

- Only iOS resolves the storage/logger and recovery component implementations.
  Android and Web resolve no-op/passthrough files that import no diagnostic native
  storage or sharing code.
- Even on iOS, recording and the recovery screen require both an explicit
  `enabled: true` in `ios-login-diagnostics.json` **and a Release JS bundle**
  (`__DEV__` false). Development/Expo Go previews do not show them.
- The current source is intentionally prepared with that switch **on** for the
  next diagnostic iOS Release build.
- No Android native configuration, Web artifact, backend, database, shared API
  client, package version, app identifier, signing owner or publishing override
  is changed. The added config plugin registers an iOS Xcode mod only.
- No Hermes/React Compiler/New Architecture setting is changed. Existing cache
  cancellation remains unawaited; clear still runs immediately afterwards.
  Queries, response handling, permissions, calling, and routing are not removed
  or replaced. The sole intended flow change is the approved diagnostic startup
  gate before mounting the normal app.
- Markers never take error objects, API bodies, headers, credentials, account or
  installation identifiers, phone numbers, patient data, or URLs.
- Marker records use fixed stage names, sequence/elapsed time and safe build
  metadata. No raw JS/error stack is exported in this variant.
- Records append synchronously in the private app Documents subdirectory
  `perfusion-ios-login-diagnostics`; no broad file-sharing entitlement is enabled.
  The OS share sheet opens only after the requester's explicit action.
- Recording is bounded to 160 stage records and 96 KiB. Repeated renders/polls
  do not flood the log. Manual login/exchange permits fresh stage markers without
  resetting the total bounds, so startup cache clearing cannot mask login's.
- Diagnostic file/logging failures are caught and must not abort login. No
  timers, diagnostic network requests, telemetry, analytics or dependencies
  are introduced. The new `.then` observer of cancellation is diagnostic-only;
  it never delays clear or awaits cancellation.

These are safeguards established by source inspection, not a guarantee of
unverified native behavior. Synchronous writes add overhead and can affect
timing. Closing each append improves capture chances but is not an `fsync`
guarantee: a sudden crash may lose or truncate the last note.

## What the markers distinguish

They cover response/JSON handling, secure session writes, user normalization,
account-change cancellation and clearing, state publication, login routing,
authenticated root/tabs rendering and commit, installation-ID storage, ordinary
push registration, native call-module/listener/push initialization, missed-call
hook processing, and dashboard spread/sort/summary processing.

`cache.cancel.return` and `cache.clear.return` mean **synchronous return**.
`cache.cancel.settled`/`rejected` observes later promise settlement; clearing does
not wait for it. `auth.publish.return` means `setUser` returned, not that a screen
committed; `root.auth.commit`, `tabs.commit`, and `dashboard.commit` are separate.
Missed-call query markers surround hook/query-key setup, not network completion.
Dashboard `data` markers distinguish first populated-data processing from its
initial empty render.

The last saved marker narrows the boundary but does not establish root cause.
For example, a begin without a return can also mean the final write was lost.
Do not treat a no-crash diagnostic attempt as proof the original crash is fixed.

## Exact-build metadata and source maps (developer handoff)

The iOS-only prebuild plugin:

- Hashes an allowlisted source/config manifest (never `.env`, credentials,
  Google service configuration, runtime uploads or clinical assets).
- Generates a random capture-build reference and source digest embedded in the
  diagnostic JS log header. The app also records the native embedded build number.
- Configures the existing Release bundling phase's `SOURCEMAP_FILE` so React
  Native retains its **Hermes-composed** map for that exact bundle.
- Retains the exact `main.jsbundle`, `main.jsbundle.map`, source-manifest hashes,
  and build metadata with bundle/map SHA-256 in
  `generated-artifacts/ios-login/`, outside the `.app`/IPA.
- Fails the diagnostic Release build explicitly if the expected bundle, map or
  source identifiers are missing, rather than distributing an unmappable build.

`eas.json` adds the supported **production iOS-only** `buildArtifactPaths` setting
for that directory. Build artifacts/maps are private developer material, not
files for the requester to expose publicly. Match `captureBuild`, `sourceDigest`
and native build number to the exported phone log before interpreting a JS
location. Retain the cloud build reference and the project's merged source
revision with these artifacts. A rebuilt map is not an exact substitute.

The build log emits `[perfusion-ios-login-artifacts]` after retention succeeds.
The existing Replit flow is managed; its undocumented overrides may replace
`eas.json` settings. Source code configures retention/upload, but the managed
flow's artifact availability has **not** been runtime-verified. Confirm the
authorized build owner can obtain the additional build-artifact archive before
claiming map retrieval works. If not, report that publishing-pipeline blocker;
do not circumvent private-project permissions, use another identity, request
credentials, or embed maps in the shipped app.

Preserve the known cloud bundle override `com.perfusion.workspace` and project
`3f159649-e75f-4525-93ec-54cca1d07317`. Do not rewrite checked-in identifiers to
match or replace Replit's publishing path with EAS CLI commands.

References:
- https://docs.expo.dev/eas/json/ (`buildArtifactPaths`)
- Installed React Native `scripts/react-native-xcode.sh` (Hermes map composition)
- https://support.apple.com/guide/console/log-messages-cnsl1012/mac
  (optional Mac live capture, not required for the saved phone log)

## Disable after investigation

Set `enabled` to **false** in `ios-login-diagnostics.json` before the next normal
iOS build. The same Release path then mounts the app without the recovery
screen, writes no diagnostic logs, and registers no diagnostic Xcode mod.
The installed TestFlight troubleshooting build stays diagnostic until replaced.
Use a fresh cloud-generated iOS native project; do not reuse an earlier locally
generated diagnostic Xcode project with a stale bundle-phase modification.
The previous bounded private log is not read/shared by the disabled build.

## Differential remains unconfirmed

Supplied build-2 evidence identifies a null internal pointer dereference during
outer GCScopeMarker cleanup in Hermes `hermesBuiltinArraySpread` at `0x99f24`,
matching the official RN 0.81.5 iOS Release Hermes binary. It does not identify
the initiating JS caller.

The strongest concrete application-path candidate remains the shared account
transition's query-cache reset before `setUser`: installed query-core 5.100.9
spreads `Map.values()` in `QueryCache.getAll()` on cancellation/clear paths.
Dashboard spreads, engine defects and earlier native memory corruption remain
possible; React Compiler and EXIF involvement remain unproven. No speculative
fix was applied.
