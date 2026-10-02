# Perfusion native regression flows

## Status and safety

These are **authored, not executed or device-validated** in Replit. This environment
has no Maestro CLI, adb, attached Android device/emulator, or iOS simulator.
Selectors and OS-dialog behavior must be calibrated on the next installed APK.
They do not certify release readiness.

Run ONLY against disposable QA accounts, synthetic patients and test consultations.
An installed APK uses its compiled API domain; setting a shell variable does not
redirect it. If the APK points at the live API, all writes are live. Never run
`destructive` or `calls` flows with real clinical accounts. Booking/chat writes are
persistent. Availability/name restoration is not guaranteed after an interrupted
test. Do not automatically retry booking/advisory submissions.

## Setup

Install the current Maestro CLI on the device-test workstation. Install the APK
with package `com.perfusion.mobile` and connect an Android device or emulator.
Grant required notification/camera/microphone permissions separately; test refusal
and permanently-blocked permissions in the manual matrix.

Prepare approved email/password accounts for both roles. The seeker must already
have a staffed callback device linked to this installation. The provider must
have an active professional profile, a future free slot, and an initially
available status for the availability toggle/restore test.

Supply parameters privately using Maestro `-e NAME=value` on your test workstation
(never commit passwords here):

- `SEEKER_EMAIL`, `SEEKER_PASSWORD`, `PROVIDER_EMAIL`, `PROVIDER_PASSWORD`
- `CONSULTANT_NAME`, `AVAILABLE_SLOT_LABEL` (the exact visible NEXT AVAILABLE chip
  text for that consultant; the booking flow chooses that slot)
- `TEST_PATIENT_NAME`, `TEST_MESSAGE` (unique synthetic values for each run)
- `ACTIVE_BOOKING_ID`, `ACTIVE_PATIENT_NAME` (writable, current 24-hour window)
- `SCHEDULED_BOOKING_ID`, `SCHEDULED_PATIENT_NAME`, `PAUSED_BOOKING_ID`,
  `COMPLETED_BOOKING_ID` (fixtures owned by both test accounts)
- `ORIGINAL_SEEKER_NAME`, `EDITED_SEEKER_NAME`
- `CALL_CANCEL_LABEL` (exact visible cancellation control on the installed APK).
- `RINGING_INSTALLATION_ID` (an actual registered mobile installation owned by
  the provider QA account, for the callback-device selection flow).

From the mobile directory:

```sh
maestro test --include-tags smoke .maestro
# Pass the required -e parameters above; no credentials are included in this repo.
# Run destructive flows one at a time after reviewing their fixture safety.
```

## Coverage and limitations

Eight flows cover launch, persistence, login/logout, recovery navigation, seeker
booking, provider availability and persistence, consultation navigation,
Case File/vitals, repeated chat navigation, account save/restore/cancel, advisory
navigation, paused/completed/scheduled records, and caller cancellation.
The advisory smoke flow intentionally does NOT create an immutable signed record.
Live PDF generation/download, advisory submission and clinical field validation
are included in the audit's manual-device checklist.

Existing scheduled/paused/completed fixtures test status display; they do NOT
simulate a real 24-hour passage. Server lifecycle unit tests cover exact boundaries.

For calls, coordinate two logged-in phones and test BOTH directions: ring,
answer/decline/cancel races, actual remote live video on BOTH phones, mute/camera,
speaker/Bluetooth, audio↔video, minimize/PiP, background/locked/killed app, generation
isolation, reconnection, and repeated calls. A one-phone call-cancel flow and
participant-selection unit tests cannot verify WebRTC delivery.

The additional provider callback-device flow changes the account's ringing
preference, checks its selected indicator after restart, and opens missed-call
history from Account rather than a global banner. It is also authored but
UNEXECUTED; use only a disposable provider account. Verify actual ringing with
two registered provider phones and a separate seeker phone. A provider that has
never selected a ringing device retains its legacy account-wide behavior until
a choice is made. A saved choice stays in place even if its push token disappears;
calls then fail explicitly until that phone registers again or another is chosen.

Login helpers log out when needed but intentionally do not clear app data:
clearing SecureStore would regenerate the installation ID and invalidate the
seeker's previously linked callback device.

Email immutability is audited in source. Add device assertions against the
read-only Email field once native accessibility selectors have been validated.