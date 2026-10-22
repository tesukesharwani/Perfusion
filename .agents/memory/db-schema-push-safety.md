---
name: Development schema push safety
description: Schema push can request unrelated destructive changes when database constraints have drifted.
---

Never force a development schema push that requests truncating an unrelated table. Inspect the proposed operation and preserve the existing rows; apply only safe, additive development changes when needed, then resolve the underlying constraint drift separately before publishing.

**Why:** A harmless nullable-field addition prompted a schema push that wanted to truncate existing case-file data because of an unrelated unique constraint.

**How to apply:** For future database changes, review push prompts rather than accepting them automatically. Do not use this as permission to run DDL on production; production schema changes follow the supported publish flow.

Do not treat a successful post-merge callback as proof that schema synchronization completed; inspect its database-step output.

**Why:** The existing Drizzle CLI reported a non-TTY interactive-prompt error for a proposed truncation while the enclosing setup still returned success.

**How to apply:** If setup logs contain an interactive-prompt error or a truncation proposal, report the database step as blocked even if the setup callback reports success. Never retry with force to make setup pass.