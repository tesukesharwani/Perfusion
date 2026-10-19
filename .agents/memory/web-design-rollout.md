---
name: Web design rollout
description: Boundaries and acceptance rules for Perfusion's source-backed Web visual redesign.
---

Web visual redesigns must preserve existing actions, fields, routes, permissions and business logic. The interactive design reference can depict future functionality; its sample data, demo controls and unimplemented features are not application requirements.

**Why:** The user explicitly scoped the redesign to visual work and warned that the reference represents a later calling/Case File target. Dropping current controls or implementing reference-only features would change the product rather than restyle it.

**How to apply:** For the shell/Dashboard phase, leave Mobile, Admin, backend and other page contents unchanged. Keep extra current actions even when absent from the reference, and identify them to the user. A Dashboard consultation row may open the existing Web Case File, but cleanup selection and nested action clicks must retain their behavior. Do not apply that navigation to lab-report rows.

Web shell/Dashboard styling must remain light regardless of OS or saved appearance preference. Sora and Inter are self-hosted assets, and Sora must be verified as actually rendered, not merely declared in CSS.

**Why:** The user reported previous dark-mode leakage and a font installation that silently rendered Inter instead of Sora.

**How to apply:** Scope the light styles to the requested Web surfaces rather than changing global or Admin themes. Use no OS-dark media rules for these surfaces. Verify the loaded typeface and screenshots with dark OS appearance; shared token data must not automatically change Mobile consumers.

The current portal-screen rebuild targets the existing Perfusion website only. Uploaded documents titled “Mobile” supply functional reference and decision precedence; they are not permission to modify the mobile app.

**Why:** The user explicitly reiterated that everything in this portal-screen request is for the website, not Mobile.

**How to apply:** Complete the requested audit and wait for approval before implementation. Then report between Web batches A–F. Keep Mobile, Admin and paused Twilio untouched; report shared-backend gaps before any separately approved additive work.

The initial portal-build approval allowed specification-defined Web behavior. The user's later scope clarification restricts the remaining rollout to Web UI presentation using existing functionality. Project File Part C overrides the reconciled spec, which overrides visual references, but references do not authorize further functionality.

**Why:** The user approved the audited functional Web build in batches A–F, while reserving shared-backend changes and unresolved product decisions for separate approval.

**How to apply:** Restyle the existing working screens and preserve their functionality. Do not introduce HTML demo features, new backend support, unrelated service changes, or silently resolve open policy questions. Report reference features that cannot be backed by existing functionality instead of building them.

Additive backend support for booking-authorized patient history, server-calculated Provider billing summaries, and notifications/read status is approved for the Web rebuild. This does not authorize expanded record access, repricing, new payout workflows, changes to existing Mobile API responses, or edits to Admin.

**Why:** The user separately approved these audited backend gaps after the frontend approval.

**How to apply:** Add only the necessary new interfaces and metadata, reuse existing authoritative records and participant permissions, and report any further data or policy gap rather than inventing a result.

The remaining Web milestones are UI-only; do not continue the previously approved backend additions without a fresh request. Already implemented, approved patient-history and notification interfaces are not a reason to extend functionality further or automatically undo them.

**Why:** The user reiterated that this is “only UI” and expressed concern about disturbing functionality during the prolonged rollout.

**How to apply:** Reuse current APIs and existing actions. Keep booking, availability, pricing, call routing, permissions, Mobile and Admin behavior intact; flag missing functionality rather than implementing it.

The unified in-call Case File workspace targets the Provider Web audio/video-call side panel only. Standalone Case Files and Mobile must retain their existing presentation. The approved layout places patient context and vitals above the conversation with a fixed message composer. A design-only approval must not be treated as implementation approval.

**Why:** The user wants to replace competing in-call workspace buttons with the existing Case File, but explicitly distinguished this from redesigning Case Files elsewhere. They corrected the exploratory Seeker preview: Seeker calling is Mobile-only, so it must not become a Web integration requirement. Their reference image guides placement, not a replacement visual theme.

**How to apply:** Use a call-only presentation boundary while retaining the existing clinical data sources, backend behavior and role-specific capabilities. No backend changes are authorized for this redesign. Keep patient context and vitals compact so the independently scrolling chat receives most of the panel height on laptops, with the composer always accessible. Prototype with disconnected sample data; do not interpret design review as permission to change calling or clinical functionality.
