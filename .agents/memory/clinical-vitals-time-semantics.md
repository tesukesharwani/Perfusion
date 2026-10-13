---
name: Clinical vitals time semantics
description: Saved-observation urine-output semantics and preserving explicit systolic/diastolic BP entry.
---

“UO (last hour)” refers to the reported hourly urine-output measurement associated with the saved vitals observation, not a rolling calculation relative to the viewer's current time. Retain the existing mL/hr units; do not substitute intake-minus-output balance or infer missing urine output from other measurements.

**Why:** The user requested the existing urine-output data/calculation with consistent terminology for Providers, Seekers, and Seeker entry. Reinterpreting an older observation as current output would be misleading.

**How to apply:** Keep the observation's recorded date/time visible with Latest Vitals. Do not advance it on page load or refresh. A true rolling-hour calculation would require separately agreed measurement semantics.

## Blood-pressure entry

Keyboard convenience must not silently infer the systolic/diastolic separator from a fixed number of digits.

**Why:** The user required preserving explicit `128/82` entry and existing BP parsing while correcting the keyboard. Systolic values can have different digit lengths, so automatically inserting a separator can reinterpret the clinical value.

**How to apply:** Preserve explicit separator entry when changing BP keyboards. Do not introduce automatic BP formatting or validation changes as part of a keyboard-only fix.