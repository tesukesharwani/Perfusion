---
name: Case File visual direction
description: Approved visual hierarchy for the mobile Case File conversation.
---

Use the unified warm Coral/Plum consumer design across the mobile Case File, not a separate cool-toned “calm conversation” theme. Keep context and vitals compact so messages retain space. Attachments should be actionable, and signed Clinical Advisories must remain visually distinct as permanent records.

**Why:** The newer approved Perfusion reference explicitly replaces the earlier split palette with one consistent warm system. Clinical Advisories still represent signed, immutable records.

**How to apply:** Use the shared Coral/Plum tokens for the header, chat, cards, and controls. Keep clinical context concise, and never style a signed Clinical Advisory like an editable chat bubble.

For Case File chat, show images and videos directly without an outer colored message card or nested preview border; subtle rounding on the media itself is appropriate. Documents retain file-style cards. Portrait media should have enough height to be recognizable inside the conversation, and filenames should not appear in chat or its media viewer. A WhatsApp example was supplied only to illustrate media placement and proportions, not to adopt its palette, fonts, or other styling.

**Why:** People reviewing clinical conversations need to recognize the media without opening every file, while raw upload names add noise and can expose unnecessary information.

**How to apply:** Retain original filenames in private storage/downloads, but display neutral media type labels where needed. Keep visual treatments in Perfusion's existing design system.

Case File visual references are references only, not replacement implementation.
Existing app typography, colors and theme tokens take precedence over prototype
HTML. Preserve Seeker/Provider differences and existing card visibility rules.

**Why:** The user explicitly limited the compact Case File request to assigned
device presentation and vital chips, prohibited copying prototype HTML, and
emphasized preserving role-specific features and keyboard behavior.

**How to apply:** Make bounded changes inside the existing components. Only
requested local presentation state, such as expansion, is appropriate for a
UI-only request; leave API calls, data calculations, permissions, navigation,
messaging and keyboard handling unchanged.

For Seeker Case File space-saving changes, compact the collapsed callback
summary only; preserve its existing expansion interaction, animation and
expanded contents. Compact Vitals controls without sacrificing touch targets
or changing Provider presentation.

**Why:** The user explicitly requested more chat space, not changes to the
expandable sections or clinical workflows.

**How to apply:** Keep compact styling role-specific and separate visual
button size from its touch area. Leave chat and scrolling behavior unchanged.