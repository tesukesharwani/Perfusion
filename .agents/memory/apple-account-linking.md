---
name: Apple account linking boundaries
description: Conservative identity linking and Android scope for Apple authentication
---

Never reconcile an Apple private-relay email with a different existing email by
guessing. Do not silently attach an Apple identity, or another provider identity
to an Apple account, based on email alone.

**Why:** Perfusion has established hospital and consultant accounts with clinical
history and role approvals. Convenience linking must not duplicate those accounts
or create an unapproved alternative path into them. Apple's relay email cannot
prove equivalence to a different email in the existing directory.

**How to apply:** Preserve existing Google/password accounts. Use verified Apple
subject for returning Apple users; a collision needs the existing sign-in method
or a separately approved authenticated linking feature. Do not enable Android
Apple sign-in until its separate browser handoff has been implemented and
verified. Platform configuration and live-device success must be reported
separately from synthetic tests.

The user confirmed that the existing App Store Connect iOS app and Apple
Developer App ID use `com.perfusion.workspace`, not `com.perfusion.mobile`.

**Why:** The established Apple app identity must be preserved; an Android package
name or a checked-in Expo value does not establish the existing iOS store identity.

**How to apply:** Treat `com.perfusion.workspace` as the user-confirmed iOS
identity when planning Apple configuration. Inspect current build configuration
and server audience restrictions for mismatches before claiming setup is ready.
Do not change the Android package to match iOS.
