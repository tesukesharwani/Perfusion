---
name: Mobile browser interaction readiness
description: Avoid false failures when automating callback-directory actions and confirmation dialogs.
---

Browser interaction tests must wait for enabled controls and completed
confirmation-dialog dismissal, not just the appearance of a button or heading.
Judge success by the resulting request and rendered state, not click delivery.

**Why:** Directory refreshes briefly disable actions, and shared confirmation
actions are deferred until dismissal completes. Fast automation can click an
inactive control or act on a closing dialog, producing false application failures.

**How to apply:** Wait for enabled-state semantics before pressing, then wait for
the confirmation to close and its effect to complete before opening another
dialog. Keep native-device verification separate from browser interaction checks.

Do not assume native accessibility props or every Pressable translate into the
DOM attributes and roles expected by a browser test.

**Why:** Expo browser checks encountered an omitted expansion attribute and a
working, existing Pressable without the assumed DOM button role. Those were
automation assumptions, not broken native handlers.

**How to apply:** Target explicit test IDs or inspect the actual rendered control,
then verify visible expansion and resulting requests. Do not change production
behavior solely to satisfy a browser locator or attribute assumption.