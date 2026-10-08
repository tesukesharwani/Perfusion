---
name: Platform calling split
description: Current calling roles, callback assignments and inactive touch/app-link activation boundaries.
---

Seeker Web has no calling, call signalling or Web-push registration. Provider desktop Web can call and receive calls; native iOS/Android remain the Seeker calling channel. Admin is exempt.

**Why:** The user explicitly replaced earlier Web-calling and callback instructions with this coordinated platform model.

**How to apply:** Preserve clinical updates separately from call events. Enforce the stored authenticated session client type on call routes, not only hidden buttons. Retain native device registration; Web device management is rename/delete only.

Provider-originated calls target only the consultation's assigned Seeker installation. Seeker native calls ring all Provider native installations and desktop sessions, superseding the older single-Provider-phone preference. Web consultation bookings require an explicit device choice, even when only one exists; this must not affect lab bookings or silently reassign existing consultations.

**Why:** Recipient ownership belongs to the consultation for Seekers, while the new Provider model permits answering on any supported session.

**How to apply:** Keep generation-specific atomic answers and dismiss competing rings without terminating the winning native installation. Do not revive paused Twilio paths or change unspecified already-in-call behaviour.

The touch gate defaults OFF and cannot activate without both store URLs. App links require public association files, actual Apple Team ID and matching Android signing fingerprints plus new native builds. The portal domain must not be moved automatically.

**Why:** Store availability and verified native association are prerequisites; browser delivery is best-effort and untested hardware behaviour must not be represented as confirmed.

**How to apply:** Report real-device/closed-browser test gaps honestly. Use the Play App Signing certificate for Play-distributed installs and the certificate of the actual APK for sideloaded installs, not an unrelated upload certificate.
