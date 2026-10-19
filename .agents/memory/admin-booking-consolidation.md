---
name: Admin consultation form consolidation
description: Product direction for a single Admin booking form using the Mobile Seeker patient-booking fields and journey.
---

Use the Mobile Care Seeker New Consultation patient-booking form as the reference for Admin consultation fields and their data journey. Keep Bookings as the single Admin entry point and hide the separate Appointments section after the consolidated form is complete.

**Why:** The user identified two Admin forms with inconsistent useful and obsolete fields and explicitly requested one form, rather than repairing both independently.

**How to apply:** Plan and obtain approval before building this consolidation. Preserve Mobile itself and existing consultation records. Reuse registered callback devices, hospital-scoped patient identity, clinical fields, and booking-linked attachment flows; do not introduce a separate patient or upload system.

Admin custom scheduling is an appointment booked on the Seeker's and Provider's behalf, not a separate consultation type. Only published availability membership is optional; the normal patient journey, Pay Later handling and consultation lifecycle remain in force.

**Why:** The user clarified that Admin needs to arrange a mutually requested time without requiring the Provider to publish a new slot first, and explicitly chose to retain Pay Later and existing lifecycle statuses.

**How to apply:** Keep this exception confined to Admin booking creation. Preserve overlapping-booking protection, consumer booking validation, and provider availability records; do not add a second appointment mechanism or reinterpret consultation duration/status.
