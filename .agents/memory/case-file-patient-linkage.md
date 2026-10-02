---
name: Patient-specific Case File data
description: Safe linkage rules for patient details and longitudinal history across Case File bookings.
---

Show patient details as current-case data only when they are stored with, or explicitly linked to, the booking. A seeker account is not a patient identity and must not be used as the key for patient-specific history.

**Why:** One seeker account can create bookings for different patients. Account-scoped baseline medications, parameters, admissions, or emergency contacts can therefore be shown against the wrong patient.

**How to apply:** Keep unlinked bookings limited to their booking-specific data. Reuse longitudinal patient history only after introducing or confirming a reliable patient-to-booking link; never infer that link from the seeker account alone.