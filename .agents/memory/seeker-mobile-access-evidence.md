---
name: Account access evidence
description: Meaning and privacy boundaries for native and Web account access evidence.
---

Mobile access means a backend-confirmed active native account was
published in authentication context and its acknowledgment reached the server.
Verification/profile/approval screens count; Dashboard entry is not claimed.
Provisional recovery does not count until password change or explicit continue
completes. No historical evidence may be inferred from sessions, push tokens,
callback devices or account creation.

Access evidence applies to Seekers, Providers/doctors and Admins. Web evidence
means confirmed authentication or successful existing account-session access,
not an exact login. Native Google browser handoffs must never count as Web.
Preserve historical Seeker observations with unknown platform, independently
of later known platform observations; never infer a historical latest event.

**Why:** The administrator needs an account-level first-observed answer, not
installation attestation, a reconstructed historical first login or login analytics.

**How to apply:** Keep the timestamp private to the Admin user-list surface and
outside broadly serialized user models. Preserve the first server-observed time.
Keep tracking best-effort and independent of authentication, navigation, push
permissions and callback devices. A backend update alone cannot cover old app
versions; distinguish local tests from installed native release validation.
