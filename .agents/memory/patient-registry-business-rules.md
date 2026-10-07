---
name: Hospital patient registry business rules
description: Finalized patient, follow-up and billing requirements across Web and Mobile; architecture approval is separate from milestone implementation authorization.
---

Patients belong to a Seeker Hospital entity, not an individual Seeker account. Multiple approved Seeker users share that hospital's patient database and future patient history. No cross-hospital patient directory is permitted. Provider organizations and their consultant identities remain separate.

Reuse the existing Seeker Hospital/account representation. Do not introduce a duplicate hospital entity/table; extend the existing account relationship where necessary.

**Why:** The user explicitly corrected the proposed new hospital entity: the existing system already represents Seeker Hospitals correctly.

**How to apply:** Preserve account identities for authorship and operational ownership, but use verified hospital membership for patient isolation. Do not infer membership from matching names or addresses.

The permanent profile contains only full name, recorded age, sex, Perfusion Patient ID and multiple mobile numbers. Seekers cannot edit identity/demographics; there is no normal deletion or separate Add Patient workflow. Selecting a patient links the booking; not selecting one creates a patient during booking. New phone numbers are appended. Existing UHID remains case/booking-specific.

**Why:** The user requires minimal booking friction without replacing existing case identifiers.

**How to apply:** Do not introduce DOB, address, blood group, automatic identity merging or phone-based identity matching. Historical bookings will not be retrospectively merged into patients; the registry starts with future bookings after activation.

Patient IDs use three hospital letters, three city letters and a five-digit sequence. They are server-generated, system-unique, permanent, never reused and independent of patient names/phones. Existing IDs survive hospital/city renaming. Display them in brackets beside patient names on relevant screens/documents.

**Why:** The finalized format supersedes the earlier four-digit proposal.

**How to apply:** Resolve collision-safe allocation and capacity in the architecture; do not silently change the requested format or rewrite signed historical documents.

Follow-up classification is server-owned: same Seeker Hospital, same permanent patient and same consultant, using scheduled consultation times and the most recent consultation with that consultant within 168 hours. The previous scheduled time must be strictly earlier than the new scheduled time; a future scheduled consultation must never count as previous. Specialty changes do not change consultant identity. No Seeker override is allowed.

**Why:** Booking creation time, provider organization and manually supplied follow-up flags do not implement the finalized business rule.

**How to apply:** Keep new booking classification separate from clinical review entries and follow-up access controls. Do not infer additional status-eligibility rules from the scheduled-time requirement.

Default Seeker charges are INR 1500 First / 1250 Follow-up; default consultant payouts are INR 1000 First / 750 Follow-up. Consultant-specific payouts can differ by category. Global/hospital discounts are separate by category and use one percentage or fixed method. Future configuration changes cannot silently reprice saved consultations/invoices.

**Why:** The user finalized independent charges and payouts, with preserved historical pricing.

**How to apply:** Reuse existing billing foundations. Keep individual invoice adjustments separate from future configuration. One invoice belongs to each consultation; combined statements do not replace individual invoices. Payment events/reversals and payout adjustments require audit records and remarks as specified.

The latest applicable pricing/discount configuration action wins across global and hospital-specific scopes, based on its effective/configuration timestamp. Hospital-specific settings do not permanently override newer global actions. Preserve immutable configuration/version records and lock consultation pricing at confirmation.

**Why:** The user explicitly rejected permanent hospital-specific precedence and confirmed that a newer global action applies to hospitals with older individual configurations.

**How to apply:** Select the latest applicable action for the consultation category, retain deterministic ordering, and never silently reprice existing consultations/invoices.

Implementation must cover existing Web and Mobile, with backward-compatible rollout and controlled activation. Architecture approval is not implementation authorization: each shared-impact milestone requires an explanation of affected areas, Mobile impact and protection, followed by separate user confirmation.

**Why:** The user approved the architecture direction while explicitly withholding permission to implement, and repeated the milestone safety rules.

**How to apply:** Do not implement during audit/readiness requests or treat Mobile as an optional later addition. The user requires no tests during planning/readiness and asks to handle post-implementation testing themselves.
