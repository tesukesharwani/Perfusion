---
name: Consultant photo compatibility
description: Historical inline photos remain valid alongside newer public-storage photos.
---

Consultant photo references can legitimately be inline `data:image/...` images as well as public HTTP storage URLs. Preserve both formats; prepend the API address only to relative paths.

**Why:** Production contains valid historical inline PNG photos alongside newer public-storage photos. Treating inline data as a server path makes only the historical photos disappear. These database-backed images are not the same as stale, ephemeral local-upload references.

**How to apply:** Any mobile image URI normalization must retain inline image data unchanged. Consultant selection surfaces must also include the canonical `photoUrl` field, not just legacy photo aliases. Do not rewrite individual records or weaken storage permissions to resolve a client URI-format issue.

Mobile doctor-list performance changes must preserve original photos and digital signatures in storage. Use response-only, content-versioned image references for embedded assets; do not migrate, drop or recompress the underlying records merely to reduce list size. Leave Web and detailed-profile representations intact.

**Why:** Embedded legacy assets can dominate a list response and delay every doctor's appearance until the whole payload is downloaded and parsed. The approved scope is faster mobile list delivery with exactly the same assets, not a storage migration or a change to the separate Consultations/bookings flow.

**How to apply:** Keep the mobile representation isolated, including HTTP cache variation by the mobile request header. Asset reads must preserve the list's eligibility/access boundary, serve current original bytes, and revalidate; content changes must change native image cache keys.

Web consultant-card views may opt into the existing lightweight response without changing the default Web API representation or backend. This must not switch Web availability display to its extra mobile next-slot field. Keep card-list caches separate from full-record caches while retaining their common invalidation prefix.

**Why:** The approved Web performance change is transport-only. The alternate response includes mobile-specific scheduling information that must not silently change Web scheduling semantics, and full-record consumers must remain unaffected.

**How to apply:** Preserve the existing Web availability field and sorting inputs, refresh cached cards on entry, and leave booking, detailed-profile and administrative response consumers on their existing data flow.