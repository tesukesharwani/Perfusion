---
name: iOS Release diagnostic evidence
description: Capture and evidence constraints for investigating the TestFlight login crash
---

Require an accessible installed-Release log retrieval path before adding login
breadcrumbs or asking for another diagnostic build. Ordinary Apple crash reports
do not carry custom JavaScript stage markers.

**Why:** A Release crash instruction can identify an engine builtin without
identifying the initiating JavaScript operation. An unreadable diagnostic build
adds no evidence and must not be presented as a fix.

**How to apply:** Establish capture prerequisites first. If connected-device
Console capture is unavailable, obtain approval for a phone-only retrieval design
before adding UI, entitlements, persistence, or telemetry. Keep cache lifecycle,
compiler/engine settings, and cross-platform behavior unchanged until evidence
justifies a separately approved change.

The requester subsequently approved a phone-only diagnostic build with private
local progress-note storage and a recovery/export screen before automatic
session restoration, while explicitly requiring safeguards for working Android
and Web. This approval does not extend to telemetry services, broad file-sharing
entitlements, speculative fixes or automatic publishing.

**Why:** A saved session can reproduce a login-transition crash on relaunch,
making an export action inside the authenticated app unreachable.

**How to apply:** Keep the recovery entry before auth providers in diagnostic
iOS Release builds only. Treat local log survival and managed-build artifact
retrieval as unverified until demonstrated, not as guaranteed capabilities.
