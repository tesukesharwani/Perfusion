---
name: Shared mobile backend
description: Architecture rule for keeping Perfusion web and mobile data synchronized
---

The website and mobile application must use the same API server, authentication records, provider profiles, bookings, files, and PostgreSQL database. Mobile clients must not connect directly to PostgreSQL or maintain a parallel application database.

**Why:** A single server-owned data source keeps account approval, role authorization, booking ownership, prescriptions, and consultation state consistent across web and mobile while allowing both clients to remain active simultaneously.

**How to apply:** Add mobile behavior through authenticated API endpoints. Select role-authorized endpoints for seekers and providers, keep credentials in secure device storage, and make backend changes backward-compatible with the existing website.

An APK rebuild alone cannot deliver backend endpoints missing from the published
server. Pair API-dependent mobile releases with the backend publish.

**Why:** The Profile missed-call loader received authenticated 404 responses
from the published server even though the endpoint existed in the workspace.
Moving the UI cannot by itself make an older published backend support that API.

**How to apply:** Check actual published request statuses when a mobile-only
loader fails; distinguish working development code from shipped code. Verify the
API and UI separately, state the publish/build requirements, and never substitute
fake records or silent empty-data fallbacks for a failing inbox.