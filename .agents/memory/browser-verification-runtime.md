---
name: Browser verification runtime
description: Documented testing-helper support can differ from the active runtime; keep UI-only checks isolated from app authentication and real data.
---

Recheck testing-helper support rather than assuming it is available or impossible. Its documented configuration has been both accepted and rejected, including changes within the same day. An accepted worker can still lose its browser mid-capture with `Browser closed` or lack authenticated fixture support; a previous worker may also be unavailable after a runtime change.

**Why:** The skill and active callback have differed, and a later large screenshot matrix lost its browser context; a targeted context retry also failed. Existing Chromium tools can offer a separate check without changing application authentication.

**How to apply:** If the helper is unavailable, use existing browser tooling where practical. After a closed-browser failure, retry only missing evidence once rather than repeating a full pass; report remaining gaps explicitly. Browser-only API fixtures must block real writes and cannot prove live authentication/backend behavior. Never ship an auth bypass or change app logic to accommodate fixtures.
