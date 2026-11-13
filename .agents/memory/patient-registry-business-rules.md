---
name: Hospital patient registry business rules
description: Finalized patient, follow-up and billing requirements across Web and Mobile; architecture approval is separate from milestone implementation authorization.
---

Each Seeker Hospital uses one shared hospital login. There must be no separate individual doctor/staff user accounts inside a hospital and no Admin-managed hospital-membership workflow. Patients and future history belong to that existing hospital login. No cross-hospital patient directory is permitted. Provider organizations and consultant identities remain separate.

Reuse the existing Seeker Hospital/account representation directly. Do not introduce a duplicate hospital entity/table, staff-account hierarchy or membership-mapping prerequisite. Existing callback devices/staff labels are not individual user accounts.

**Why:** The user explicitly corrected both the proposed duplicate hospital entity and the separate-user assumption: hospital staff share one login only.

**How to apply:** Use the authenticated shared hospital account ID as patient ownership and isolation scope. Do not route Seeker access through an individual-to-hospital account link, add membership approvals or change staff/callback-device behavior.

The permanent profile contains only full name, recorded age, sex, Perfusion Patient ID and multiple mobile numbers. Seekers cannot edit identity/demographics; there is no normal deletion or separate Add Patient workflow. Selecting a patient links the booking; not selecting one creates a patient during booking. Existing stored mobile numbers must remain intact. Existing UHID remains case/booking-specific.

Consultation booking must search through the existing Patient Name input, not a separate Hospital Patient field or toggle. Suggestions show stored name, age, sex and Patient ID; matching names alone must never link a record.

**Why:** The user requires one patient-name entry flow and explicit identity selection, including when several patients have the same name.

**How to apply:** Bind only the explicitly selected record. Unselected typed names use the new-patient flow. After selection, lock stored demographics, including name and existing phone; use an explicit Change patient action to clear the association and identity fields without clearing clinical details. Missing phone data remains fillable. Keep server retry protection unchanged.

Web and Mobile consultation booking use the selected patient's first saved mobile number, not a separate list of additional booking contact numbers. New patient registration in the booking flow requires one mobile number.

**Why:** The user approved removing redundant additional-number entry from both apps and requires consultations to use the number associated with the selected patient, without overwriting numbers or duplicating patients.

**How to apply:** Keep saved-number autofill and locking, allow the single required field for new patients or missing phone data, and preserve existing multiple-number records. This does not authorize changing the shared phone APIs or unrelated patient-management screens.

The Care Seeker patient-directory entry belongs in Profile, not Dashboard, on both Web and Mobile. Moving that entry does not authorize patient demographic editing or change directory permissions.

**Why:** The user requested only navigation relocation and locking autofilled demographics to prevent accidental deselection; they explicitly excluded other functionality changes.

**How to apply:** Preserve the existing directory route, hospital isolation and Provider/Admin access. Do not add profile-edit permissions or new account hierarchies as part of this UI change.

**Why:** The user requires minimal booking friction without replacing existing case identifiers.

**How to apply:** Do not introduce DOB, address, blood group, automatic identity merging or phone-based identity matching. Historical bookings will not be retrospectively merged into patients; the registry starts with future bookings after activation.

Patient IDs use three hospital letters, three city letters and a five-digit sequence. They are server-generated, system-unique, permanent, never reused and independent of patient names/phones. Existing IDs survive hospital/city renaming. Display them in brackets beside patient names on relevant screens/documents.

**Why:** The finalized format supersedes the earlier four-digit proposal.

**How to apply:** Resolve collision-safe allocation and capacity in the architecture; do not silently change the requested format or rewrite signed historical documents.

Follow-up classification is server-owned: same Seeker Hospital, same permanent patient and same consultant, using scheduled consultation times and the most recent completed consultation with that consultant within 168 hours. Only completed consultations qualify; draft, cancelled, failed, scheduled, ongoing and paused consultations do not. The previous scheduled time must be strictly earlier than the new scheduled time; a future scheduled consultation must never count as previous. Specialty changes do not change consultant identity. No Seeker override is allowed.

**Why:** Booking creation time, provider organization and manually supplied follow-up flags do not implement the finalized business rule.

**How to apply:** Keep new booking classification separate from clinical review entries and follow-up access controls. Interpret completion using the authoritative server consultation lifecycle, consistently with the clinical screens, rather than only a saved status label. Freeze booking-time eligibility for deferred billing; later completions must not change it. Do not retrospectively reprice existing invoices.

Default Seeker charges are INR 1500 First / 1250 Follow-up; default consultant payouts are INR 1000 First / 750 Follow-up. Consultant-specific payouts can differ by category. Global/hospital discounts are separate by category and use one percentage or fixed method. Future configuration changes cannot silently reprice saved consultations/invoices.

**Why:** The user finalized independent charges and payouts, with preserved historical pricing.

**How to apply:** Reuse existing billing foundations. Keep individual invoice adjustments separate from future configuration. One invoice belongs to each consultation; combined statements do not replace individual invoices. Payment events/reversals and payout adjustments require audit records and remarks as specified.

The latest applicable pricing/discount configuration action wins across global and hospital-specific scopes, based on its effective/configuration timestamp. Hospital-specific settings do not permanently override newer global actions. Preserve immutable configuration/version records and lock consultation pricing at confirmation.

**Why:** The user explicitly rejected permanent hospital-specific precedence and confirmed that a newer global action applies to hospitals with older individual configurations.

**How to apply:** Select the latest applicable action for the consultation category, retain deterministic ordering, and never silently reprice existing consultations/invoices.

Pricing/discount configuration, invoice adjustments, payment marking/reversal and consultant payout adjustments are Admin-only. Seekers view relevant billing; patient-history access grants no payment, calling/callback or signing rights. Invoice revisions cannot reduce the charge below money already paid; return a clear error. No credit/refund system belongs to this feature.

**Why:** The user explicitly resolved financial permissions and overpayment-adjustment handling.

**How to apply:** Preserve operational permissions separately from hospital-level history authorization. Do not add Seeker financial controls or a credit/refund subsystem.

The patient workflow applies universally to Care Seeker hospitals, not through per-hospital opt-in activation. Compatible Web and Mobile versions are still required. No silent fallback may create duplicate patients or bypass new logic. Legacy bookings remain accessible, and old follow-up entry points must not be retrofitted into the new patient system.

**Why:** On 2026-10-08 the user explicitly rejected hospital-by-hospital activation and requested universal availability to check bugs. Operations are paused during the transition and will resume only after all work is complete; protecting ongoing live operations is not a current constraint.

**How to apply:** Do not ask which hospital to activate or require account-specific enablement. Feature availability for APK checks and resuming business operations are distinct. Keep hospital data isolation, approval checks, permanent-ID configuration and compatible-client checks intact. Do not interpret universal availability as permission to delete data, remove access controls or guess missing city information.

Ask for an explicit required City alongside Address in Seeker registration and make City editable in Seeker Profile on both Web and Mobile. Existing accounts will update City in Profile; do not infer it from addresses.

**Why:** The user rejected the address-parsing/city-catalog approach as unnecessarily complicated and explicitly chose a simple registration/profile field. This supersedes earlier attempts to reuse the free-form address as a city source.

**How to apply:** Use the saved City directly for readiness and permanent-ID allocation. Require it in password registration and Google profile completion for Seekers, not Providers. Preserve existing Provider location behavior, all frozen prefixes and permanent IDs. Do not add geocoders, geographic catalogs, fuzzy corrections or automatic address backfills.

Implementation must cover existing Web and Mobile, with backward-compatible rollout and controlled activation. Architecture approval is not implementation authorization: each shared-impact milestone requires an explanation of affected areas, Mobile impact and protection, followed by separate user confirmation.

**Why:** The user approved the architecture direction while explicitly withholding permission to implement, and repeated the milestone safety rules.

**How to apply:** Do not implement during audit/readiness requests or treat Mobile as an optional later addition. The user requires no tests during planning/readiness and asks to handle post-implementation testing themselves.

Patient creation, appended phone numbers, consultation creation and initial clinical records must commit together. Identical submission retries must return the committed consultation instead of creating another patient. Patient-ID reservations may leave gaps after failed or abandoned bookings; reserved numbers are never reclaimed.

**Why:** Lost responses must not create duplicate patients, and permanent IDs must never be reassigned. The existing callback-device guard holds a hospital-user `NO KEY UPDATE` lock; authorizing patients with `FOR SHARE` on another connection under that guard can deadlock.

**How to apply:** Reserve identities before taking the callback guard. Use the guard's transaction client for patient authorization and all patient/booking writes; never open an independent patient-write transaction beneath it. Keep retry keys stable for an identical payload.

Legacy follow-up entry points apply only to unlinked legacy consultations. Patient-linked consultations must use the patient-aware booking path, never silently create an unlinked follow-up.

**Why:** The user prohibited retrofitting legacy follow-up flows and silent bypasses of the new patient workflow.

**How to apply:** Preserve legacy-record access and legacy follow-up rules; explicitly reject a patient-linked case passed to the old entry point instead of guessing or backfilling a patient relationship.

Patient-aware First/Follow-up classification is a server-owned booking-time snapshot, separate from the legacy follow-up/pricing flag. Later completion of another consultation must not retroactively change the saved category. Future bookings compare actual saved appointment schedules, not creation/completion times or stale classification snapshots.

**Why:** The agreed rule requires a completed earlier consultation at booking time, while booked charges must remain locked. Reusing the legacy flag would unintentionally activate its old pricing behavior before the new financial milestone.

**How to apply:** Save the decision and qualifying previous consultation atomically with the booking; retries return that same decision. Include exactly 168 hours, exclude equal/future scheduled times, and fail explicitly on ambiguous patient-linked schedules rather than guess.

Booking retry identity follows the hospital/patient/consultant/slot and clinical intent, not background-refreshed server quote fields. A lost successful response must replay the already saved booking and its locked charge even if configuration changes before retry.

**Why:** Automatically rotating a request key when a quote refreshes can create another permanent patient after an unseen successful save.

**How to apply:** Keep server/client intent fingerprints aligned, excluding derived financial quotation fields but retaining user choices such as Admin pay-now/pay-later. Capture the returned booking total for success screens rather than continuing to show live quote prices.

Booking confirmation must not require the Seeker to load or approve a billing quote. Remove unsolicited price-lock explanations and price-preview gates from both Web and Mobile booking journeys.

**Why:** The user clarified that billing was the requested feature, not a price-approval prerequisite that disables consultation booking. They explicitly requested an audit of both clients and the shared server before implementation.

**How to apply:** Keep clinical/identity validation, actual availability, callback selection, hospital isolation and duplicate-submission protection separate from billing preview state. Preserving an original financial snapshot is not permission to demand a pre-booking quote.

The user approved saving a valid consultation with billing pending when its charge cannot be calculated. Unknown charges are not zero, are not payable, and must not be shown as paid; only Admin resolves the financial record.

First/Follow-up eligibility is independent of charge calculation. Preserve a successfully established category even when pricing fails, and retain that original category when Admin resolves billing later. If eligibility itself cannot be established, leave it unresolved rather than inventing a category.

**Why:** The user explicitly confirmed that selecting an eligible existing patient must still produce a Follow-up consultation, not lose that classification because billing is pending.

**How to apply:** Keep the exact selected patient identity and original scheduled-time classification authoritative. Autocomplete and financial recovery must not change the same-hospital, same-consultant, completed-only 168-hour rule.

**Why:** A billing-calculation failure must not prevent the clinical booking, while invented charges or payment states would corrupt accounting.

**How to apply:** Display pending amounts honestly in both clients and exclude them from calculated totals. Deferred First/Follow-up classification must use consultations completed at the original booking time, never later completions. Preserve saved clinical intent and existing financial history when resolving billing.

Original pricing snapshots are immutable history, not the current invoice total after an authorized revision. Billing views use the current revised invoice charge or role-appropriate payout; original values must be explicitly labeled as original.

**Why:** Admin may revise charges and payouts, while configuration changes must never silently reprice an existing invoice. Showing the original snapshot as the current total hides legitimate revisions.

**How to apply:** Keep revisions and payment/reversal events append-only against the existing consultation invoice, update its authoritative current totals atomically, and never create a second independent billing authority.

Seeker payment status and Provider entitlement are separate from evidence of actual Provider bank settlement. Do not infer disbursement from customer payment or consultation completion.

**Why:** The user explicitly limited charge/payout corrections to accurate displays and required separate approval before changing settlement processing, payout eligibility or transaction states.

**How to apply:** Describe saved entitlements and customer payment status accurately. If actual disbursement evidence is absent, do not label an entitlement as bank-settled; correct wording without inventing a payout state or infrastructure.

Consultant-specific category payouts are independent overrides of the applicable global/hospital default payout; newer charge/discount policies do not silently remove a consultant override.

**Why:** Global/hospital latest-action precedence governs the pricing policy, while the approved consultant-specific payout exceptions are a separate configuration.

**How to apply:** Resolve both from immutable actions, retain their provenance in the booked snapshot, and leave previously booked payouts unchanged except for an explicit audited Admin adjustment.

Patient history reuses the authorized Case File records rather than copying clinical data. History presentation is read-only, but must not change normal operational Case File capabilities or cached data used by other views.

**Why:** The same booking is accessible as both an operational consultation and an archive. Mutating shared query-cache capabilities would accidentally disable valid actions in the operational screen.

**How to apply:** Narrow capabilities only in observer-local history presentation, retain existing booking-scoped authorization and private document downloads, and grant no new cross-hospital or Provider history access.
