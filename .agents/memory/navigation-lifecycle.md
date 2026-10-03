---
name: Navigation lifecycle during external pickers
description: Preserve unsaved consultation state during same-account background refreshes without weakening initial account checks.
---

After an account's initial startup checks finish, background account/device
directory refreshes must not replace or unmount its navigation tree. Keep the
initial checks for new accounts and preserve genuine sign-out/account-switch
routing.

**Why:** External Android document pickers temporarily background the app.
Returning triggers account/device refreshes; rebuilding navigation discards
unsaved patient details, the selected slot, and file-selection callbacks.

**How to apply:** Separate initial account readiness from refresh-in-progress
state. Preserve mounted forms for the same initialized account instead of adding
a parallel storage system for clinical drafts.