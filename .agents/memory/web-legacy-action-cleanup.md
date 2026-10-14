---
name: Web legacy action cleanup scope
description: Approved legacy authoring cleanup and controls explicitly deferred for later user review.
---

Use Advise as the Web clinical-authoring entry point. The user approved hiding old Generate Summary, draft-editing shortcuts, in-call summary editors, and Add Review Summary entry points, not deleting their handlers, APIs, or records. Historical viewing and downloads must remain accessible. Legacy follow-up shortcuts should remain only for unlinked legacy bookings, not patient-linked bookings.

**Why:** The user wants older authoring actions removed from the Web UI while keeping newer workflows and existing historical information. This is not authorization to change Mobile or shared backend behavior.

**How to apply:** Keep future cleanup Web-local and preserve distinct historical records and their downloads.

The user explicitly deferred decisions on voice/video call controls. Leave these unchanged until reviewed again with the user.

**Why:** These audited areas contain distinct functions or uncertain overlap; the user requested another discussion after the approved cleanup.

**How to apply:** Do not treat approval to remove older authoring controls as permission to consolidate or remove these deferred features.

For the document-panel review, the user identified two intended sources of patient reports/treatment charts: uploads in the new-consultation booking form, and files uploaded in Case File Chat by either participant on Web or Mobile. Any additional upload entry point must be flagged before proposing removal or consolidation.

**Why:** The user wants the Reports panel's actual sources explained, rather than assuming separate endpoints represent distinct required features.

**How to apply:** Trace booking and chat uploads together; distinguish uploaded patient documents from signed/generated Clinical Advisory records.

The user approved removing additional Web upload UI in the video-call Reports panel and Seeker dashboard, disabling the retained Consultations upload dialog, and removing the optional signed-PDF picker from Web Advise. Advise remains text-only on Web with generated signed PDFs; historical documents remain viewable. Mobile and shared upload endpoints must remain unchanged.

**Why:** Only booking-form and Case File Chat upload entry points should remain on Web. Existing documents must not disappear as a side effect of removing older controls.

**How to apply:** Keep the Reports panel read-only for existing files, preserve chat/booking uploads and advisory history, and do not extend this approval to Mobile or backend enforcement.

The Web Case File should not have a separate Clinical Advisory trail panel; Chat provides the advisory history. Keep the Advise authoring button and advisory entries/downloads in Chat.

**Why:** The user explicitly chose Chat as the place to view this consultation's advisory history instead of showing the same entries again in a separate panel.

**How to apply:** Do not restore the separate Web trail panel without approval. This does not authorize removing past-consultation records, advisory data, or Mobile history UI.

Keep all existing read-only Clinical Summary shortcuts in the Web Case File.

**Why:** After reviewing their shared destination, the user explicitly chose to keep the shortcuts unchanged.

**How to apply:** Do not consolidate these entry points as part of duplicate-action cleanup without new approval.

Keep the dashboard New Booking section hidden, with its implementation available for restoration.

**Why:** During the sequential review, the user moved on after the recommendation to leave the already-hidden section unchanged.

**How to apply:** Preserve the top-header New Consultation entry and the hidden section's booking and lab functionality.

Keep historical consultation details and advisory downloads accessible alongside newer Case File Chat advisories.

**Why:** The user moved on after the explanation that older signed records are not fully replaced by newer Chat advisories.

**How to apply:** Do not remove access to historical records as duplicate UI without separate approval.

Hide Patient Details, View Reports and View Treatment Chart shortcuts in the Web Provider Dashboard consultation card's expanded actions.

**Why:** The user identified these older shortcuts as unnecessary; Case File remains the primary entry for patient details and documents.

**How to apply:** Include the corresponding empty-state buttons in the hidden UI. Preserve signed-record viewing, post-consultation controls, Case File, Advise, Mobile and backend behavior.
