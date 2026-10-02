---
name: Mobile account email immutability
description: Project rule for email fields in mobile account/profile editing
---

Mobile account/profile screens must show the user's email as read-only, and mobile profile-update requests must never include email. The self-service profile API must ignore email even if a client sends it. Keep any separately authorized admin email-editing path independent.

**Why:** The user requires account email to remain visible but permanently uneditable through mobile self-service profile editing.

**How to apply:** When changing Seeker or Provider profile forms, keep email out of form state and request payloads; keep it out of the generated self-service update schema; verify the server allowlist excludes it without changing admin profile behavior.