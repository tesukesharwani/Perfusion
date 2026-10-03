---
name: Consultation callback devices
description: Account-level device directory and per-consultation assignment remain separate from ward and patient contacts
---

Maintain an account-level directory of user/device pairs and persist the assigned pair on each consultation. The registered contact number is used internally for that booking's selected-contact appointment voice reminder and for audited admin emergency use; it is separate from the booking's cellular callback number. It is not a patient emergency contact or ward contact.

An explicit account-wide active-device selection must reassign all non-expired active and scheduled consultations and become the default for new bookings. Never change completed, cancelled, or expired assignments as part of that selection.

**Why:** On 2026-10-03 the user explicitly chose “All active and new consultations” after being told this could affect other users on a shared account. That supersedes the earlier preference for exclusively consultation-level handoffs. The scope must be clear in the confirmation; adding/editing/linking alone must not silently switch the account-wide choice.

**How to apply:** Keep installation identity distinct from the active callback choice: never regenerate an installation ID to bypass duplicate protection. Another phone's directory entry can be added without linking this phone's ID, then linked on the actual phone. Explicitly confirmed moves must preserve one registration per installation and reassign active cases atomically when required. Keep booking-owned assignments authoritative for call/reminder routing, even with an account-wide default; individual Case File assignments remain supported. The four-hour due state belongs to each booking. Surface existing confirmation reminders in the Dashboard bell and push notifications, never a second blinking Dashboard body card. Do not repurpose ward/cellular callback numbers; saving a contact number alone does not activate a telephone bridge.

Provider ringing preference is different: the provider Dashboard bell selects
one registered mobile push installation account-wide. Do not turn this into a
second seeker contact directory or overwrite consultation-owned seeker choices.

**Why:** The user explicitly requires the doctor's bell to choose which phone
rings. The older implementation broadcast provider calls to all installations;
seeker calls already used a booking-owned target.

**How to apply:** Reuse the real registered push installations and server target
routing. Persist the provider choice independently of token lifetime. Once
selected, an unavailable target must fail explicitly, not fall back to ringing
other phones. Preserve legacy account-wide behavior only for providers that have
never made a choice. Keep missed-call history out of the global Dashboard overlay.

Keep the existing device directory visible during login setup, so returning users can choose their named device instead of re-entering details. Show a compact form beneath it with only "Your name", "Your device name", and "Your number". Use "user" or "name" in customer-visible callback-device wording, not "staff"; doctors may be the registered users and do not want to be called staff.

**Why:** A hidden directory creates duplicate registrations on return visits, while calling all registered users "staff" is inaccurate for doctors.

**How to apply:** Preserve account-level device linking and move confirmation. Keep transport/storage field names for compatibility, but use neutral language at all mobile callback-device selection and assignment points.

Selected-contact appointment voice reminders are claimed durably before requesting Twilio, with no automatic redial of an uncertain outcome.

**Why:** Twilio call creation and a database update cannot be atomic. Retrying after a crash could call the same staff member twice. This trades automatic retries for at-most-once dispatch and explicit failure logging; actual delivery is not guaranteed by a provider SID.

**How to apply:** Resolve the contact from the booking's selected, active, user-owned installed device near the appointment. Keep provider/admin start-time reminders separate. Never substitute the shared account, ward, or patient number, and do not describe a logged failed/unknown attempt as delivered.