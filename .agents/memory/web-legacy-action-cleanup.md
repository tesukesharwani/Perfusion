---
name: Web legacy action cleanup scope
description: Approved legacy authoring cleanup and controls explicitly deferred for later user review.
---

Use Advise as the Web clinical-authoring entry point. The user approved hiding old Generate Summary, draft-editing shortcuts, in-call summary editors, and Add Review Summary entry points, not deleting their handlers, APIs, or records. Historical viewing and downloads must remain accessible. Legacy follow-up shortcuts should remain only for unlinked legacy bookings, not patient-linked bookings.

**Why:** The user wants older authoring actions removed from the Web UI while keeping newer workflows and existing historical information. This is not authorization to change Mobile or shared backend behavior.

**How to apply:** Keep future cleanup Web-local and preserve distinct historical records and their downloads.

The user explicitly deferred decisions on video-call Reports/Chat/Case File uploads, Case File Advise versus advisory-history access, read-only Clinical Summary shortcuts, the already-hidden dashboard New Booking section, historical details/download access, and voice/video call controls. Leave these unchanged until reviewed again with the user.

**Why:** These audited areas contain distinct functions or uncertain overlap; the user requested another discussion after the approved cleanup.

**How to apply:** Do not treat approval to remove older authoring controls as permission to consolidate or remove these deferred features.

For the document-panel review, the user identified two intended sources of patient reports/treatment charts: uploads in the new-consultation booking form, and files uploaded in Case File Chat by either participant on Web or Mobile. Any additional upload entry point must be flagged before proposing removal or consolidation.

**Why:** The user wants the Reports panel's actual sources explained, rather than assuming separate endpoints represent distinct required features.

**How to apply:** Trace booking and chat uploads together; distinguish uploaded patient documents from signed/generated Clinical Advisory records. Investigation alone does not authorize removing additional paths.
