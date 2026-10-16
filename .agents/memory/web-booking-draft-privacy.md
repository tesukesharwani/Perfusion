---
name: Web consultation booking draft privacy
description: Approved boundaries for preserving in-progress Web consultation booking data.
---

Keep consultation booking drafts Web-only and tab-session scoped. Persist serializable form values and selections; do not persist selected report or treatment-chart file contents. Clear drafts after a successful booking submission, when starting a fresh consultation, and when the account or booking context changes.

**Why:** The user approved session storage for form fields and selections because clinical/patient data must survive refresh, but chose not to retain uploaded file copies on the device due to their added privacy and cleanup risk.

**How to apply:** Do not extend these drafts to Mobile, server/database storage, persistent browser storage, or file bytes without new approval. Keep existing booking validation and upload behavior authoritative.
