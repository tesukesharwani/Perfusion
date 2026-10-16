---
name: Foreground booking attachment uploads
description: Approved behavior for reports and treatment charts selected during consultation booking on Web and Mobile.
---

**Rule:** A consultation booking must complete independently of report or treatment-chart uploads. Keep uploads in a foreground-only client queue, show their temporary status in the Case File, and leave attachment persistence to the existing upload flow.

**Why:** The approved scope separates consultation booking from unreliable or slow file transfer without adding persistent pending records or new backend state.

**How to apply:** Preserve Web's per-file sharing confirmation, let Mobile upload through its existing authenticated helper, and keep queued file objects in memory only. Do not add database/API pending statuses or imply that queues survive refresh, force-close, or sign-out.
