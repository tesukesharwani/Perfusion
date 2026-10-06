---
name: Appointment reminder recipients
description: Provider pre-consultation reminders use the linked account's personal registered phone; preserve Seeker selection.
---

Provider pre-consultation voice reminders use the personal/registered phone on
the user account linked to the booked Provider. Do not substitute a clinic,
consultant-directory, patient, ward, or callback-device number when it is missing.
The Seeker's existing selected-contact lookup and call flow must remain unchanged.

**Why:** The user explicitly requested the same upcoming-consultation reminder
for the Provider's registered number, without changing Seeker behavior or
creating another reminder system.

**How to apply:** Add recipients to the existing pre-appointment job using its
timing, telephony, and at-most-once dispatch policy. Isolate recipient failures.
Keep the separate legacy start-time consultant/admin reminders unchanged.

Do not attribute simultaneous missing Seeker/Provider calls to a Web regression without tracing provider acceptance. Configuration being present does not prove the telephony account is active, and an attempted reminder is not a delivered call.

**Why:** A production investigation found both recipient jobs resolving contacts and attempting calls correctly, while the telephony provider explicitly rejected the configured inactive account. The saved claims correctly had no acceptance timestamp or call identifier.

**How to apply:** Correlate booking creation, recipient claims, scheduler timestamps, and the external response before changing application logic. Do not clear claimed reminder records or replay old calls automatically after account recovery; preserve at-most-once protection and obtain approval for any deliberate resend.