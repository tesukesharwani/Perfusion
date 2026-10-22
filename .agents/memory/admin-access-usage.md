---
name: Admin portal usage
description: Admin work is performed on Web; distinguish shared-backend security from Mobile Admin functionality.
---

The business uses Admin login on the Web app and does not use Admin login in the Mobile app.

**Why:** The user explicitly clarified this when discussing store-readiness priorities and questioned whether an Admin credential repair was actually required for store approval.

**How to apply:** Do not introduce or prioritize Mobile Admin login changes for this workflow. Explain separately whether a finding is an established store requirement, a conditional shared-backend risk, or recommended security hardening. Web-only Admin usage does not remove the need to protect patient information accessible through the shared backend.
