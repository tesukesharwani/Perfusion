---
name: Consultation callback devices
description: Account-level device directory and per-consultation assignment remain separate from ward and patient contacts
---

Maintain an account-level directory of user/device pairs and persist the assigned pair on each consultation. The registered contact number is used internally for that booking's selected-contact appointment voice reminder and for audited admin emergency use; it is separate from the booking's cellular callback number. It is not a patient emergency contact or ward contact.

The active/default callback device is a preference for future bookings only. Changing it must never reassign any existing consultation or alter its callback confirmation/reminder timestamps. Each consultation retains its explicitly assigned callback device, and a Seeker can select a different registered device when booking.

Admin-created consultations require an explicit, current callback-device choice belonging to the selected Seeker. Never preselect or silently inherit the Seeker's default, an earlier booking's device, or a ward/cellular number. Keep the Seeker's own booking-default behavior unchanged.

**Why:** The user requires Admin to deliberately choose who receives each consultation rather than relying on a saved destination.

**How to apply:** Require the choice in the Web Admin form and Admin creation API, verify the directory entry is named, linked and unarchived, and persist it on that consultation. Do not alter existing assignments or expose private device numbers in the picker.

**Why:** On 2026-10-03 the user clarified that a consultation may need to keep ringing a phone left at the hospital after the Seeker leaves. This supersedes the earlier account-wide reassignment decision.

**How to apply:** Keep installation identity distinct from the future-booking default: never regenerate an installation ID to bypass duplicate protection. Another phone's directory entry can be added without linking this phone's ID, then linked on the actual phone. A default change must not unlink an installation still assigned to active consultations; reject such a registration move rather than silently moving cases. Keep existing Provider routing, consultation-specific assignment handlers and reminder-call logic unchanged. The four-hour due state belongs to each booking. Surface existing confirmation reminders in the Dashboard bell and push notifications, never a second blinking Dashboard body card. Do not repurpose ward/cellular callback numbers; saving a contact number alone does not activate a telephone bridge.

Seeker Profile's Staff & Devices registration must remain available. A new staff/device pair is not automatically a new physical installation: retries for the same pair should reuse its existing registration, while changed contact details belong in the edit flow.

**Why:** The user later explicitly asked for Profile → Staff & Devices → Add Device to be reliable, superseding the earlier UI-only restriction. Duplicate installation errors during this flow were blocking legitimate retries.

**How to apply:** Preserve selection, editing, registration APIs, existing sessions, calling, notifications, and required login device setup. Do not silently overwrite an existing pair or the contact details relied upon by an assigned consultation.

Treat cross-account installation claims as a security boundary. Existing shared installation IDs may predate new protections; never infer which account is the rightful owner or automatically delete, unlink, or transfer either account's historical record.

**Why:** A read-only production audit found a shared installation across two accounts, and the user explicitly prohibited blind ownership changes. The existing per-account uniqueness did not rule out historical cross-account links.

**How to apply:** Prevent new cross-account claims atomically while keeping account-owned lists and existing bookings intact. Investigate any historical overlap with the affected account owners before deciding how to resolve it.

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