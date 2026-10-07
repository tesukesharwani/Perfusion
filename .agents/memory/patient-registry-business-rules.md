---
name: Hospital patient registry business rules
description: Finalized requirements for future patient, follow-up and billing work across Web and Mobile; architecture is not yet approved for implementation.
---

Patients belong to a Seeker Hospital entity, not an individual Seeker account. Multiple approved Seeker users share that hospital's patient database and future patient history. No cross-hospital patient directory is permitted. Provider organizations and their consultant identities remain separate.

**Why:** The user explicitly finalized hospital-level ownership and distinct Seeker/Provider structures after the source audit.

**How to apply:** Preserve account identities for authorship and operational ownership, but use verified hospital membership for patient isolation. Do not infer membership from matching names or addresses.

The permanent profile contains only full name, recorded age, sex, Perfusion Patient ID and multiple mobile numbers. Seekers cannot edit identity/demographics; there is no normal deletion or separate Add Patient workflow. Selecting a patient links the booking; not selecting one creates a patient during booking. New phone numbers are appended. Existing UHID remains case/booking-specific.

**Why:** The user requires minimal booking friction without replacing existing case identifiers.

**How to apply:** Do not introduce DOB, address, blood group, automatic identity merging or phone-based identity matching. Historical bookings will not be retrospectively merged into patients; the registry starts with future bookings after activation.

Patient IDs use three hospital letters, three city letters and a five-digit sequence. They are server-generated, system-unique, permanent, never reused and independent of patient names/phones. Existing IDs survive hospital/city renaming. Display them in brackets beside patient names on relevant screens/documents.

**Why:** The finalized format supersedes the earlier four-digit proposal.

**How to apply:** Resolve collision-safe allocation and capacity in the architecture; do not silently change the requested format or rewrite signed historical documents.

Follow-up classification is server-owned: same Seeker Hospital, same permanent patient and same consultant, using scheduled consultation times and the most recent consultation with that consultant within 168 hours. Specialty changes do not change consultant identity. No Seeker override is allowed.

**Why:** Booking creation time, provider organization and manually supplied follow-up flags do not implement the finalized business rule.

**How to apply:** Keep new booking classification separate from clinical review entries and follow-up access controls. Candidate-status and future-booking edge policies still require architecture review.

Default Seeker charges are INR 1500 First / 1250 Follow-up; default consultant payouts are INR 1000 First / 750 Follow-up. Consultant-specific payouts can differ by category. Global/hospital discounts are separate by category and use one percentage or fixed method. Future configuration changes cannot silently reprice saved consultations/invoices.

**Why:** The user finalized independent charges and payouts, with preserved historical pricing.

**How to apply:** Reuse existing billing foundations. Keep individual invoice adjustments separate from future configuration. One invoice belongs to each consultation; combined statements do not replace individual invoices. Payment events/reversals and payout adjustments require audit records and remarks as specified.

Implementation must cover existing Web and Mobile. The current request authorizes architecture only: no product code, database, API, UI or configuration changes, and no tests.

**Why:** The user will review the architecture before approving implementation.

**How to apply:** Treat these as finalized business requirements, not approval of a particular schema, migration, rollout or implementation.
