---
name: Clinical vitals time semantics
description: Meaning of the last-hour urine-output label and the accompanying recorded time.
---

“UO (last hour)” refers to the reported hourly urine-output measurement associated with the saved vitals observation, not a rolling calculation relative to the viewer's current time. Retain the existing mL/hr units; do not substitute intake-minus-output balance or infer missing urine output from other measurements.

**Why:** The user requested the existing urine-output data/calculation with consistent terminology for Providers, Seekers, and Seeker entry. Reinterpreting an older observation as current output would be misleading.

**How to apply:** Keep the observation's recorded date/time visible with Latest Vitals. Do not advance it on page load or refresh. A true rolling-hour calculation would require separately agreed measurement semantics.