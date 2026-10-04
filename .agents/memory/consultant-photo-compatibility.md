---
name: Consultant photo compatibility
description: Historical inline photos remain valid alongside newer public-storage photos.
---

Consultant photo references can legitimately be inline `data:image/...` images as well as public HTTP storage URLs. Preserve both formats; prepend the API address only to relative paths.

**Why:** Production contains valid historical inline PNG photos alongside newer public-storage photos. Treating inline data as a server path makes only the historical photos disappear. These database-backed images are not the same as stale, ephemeral local-upload references.

**How to apply:** Any mobile image URI normalization must retain inline image data unchanged. Consultant selection surfaces must also include the canonical `photoUrl` field, not just legacy photo aliases. Do not rewrite individual records or weaken storage permissions to resolve a client URI-format issue.