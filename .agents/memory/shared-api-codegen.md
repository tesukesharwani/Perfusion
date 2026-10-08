---
name: Shared API generation safety
description: Why schema validation should precede regeneration of shared Web/Mobile clients.
---

Validate OpenAPI changes before running the shared generator when possible. The installed generator clears its output directories before validating the specification; a rejected schema can therefore temporarily remove the clients used by both running previews.

**Why:** An invalid response description in a YAML flow mapping caused both generated output directories to be emptied before validation failed.

**How to apply:** Quote descriptions containing commas in inline YAML mappings, validate the specification independently before regeneration, and promptly regenerate from a corrected valid schema if generation fails. A schema rejection is not a reason to change client imports or application logic.
