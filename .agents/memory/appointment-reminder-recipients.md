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