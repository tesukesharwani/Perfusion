---
name: Booking image optimization scope
description: Approved scope and quality constraints for optimizing patient images during consultation booking.
---

Optimize images only in the new-consultation patient booking flow. Keep their full pixel dimensions, preserve available capture time as separate metadata, and leave ordinary chat and other Case File upload paths unchanged.

**Why:** The performance improvement was approved specifically for booking-form image uploads; broader shared-upload changes could alter unrelated clinical and chat behavior.

**How to apply:** Keep optimization invocation at booking file selection. Do not add it to the general attachment picker defaults or shared upload routes; send non-image files unchanged.
