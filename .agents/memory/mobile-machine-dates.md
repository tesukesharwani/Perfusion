---
name: Mobile machine-readable dates
description: Keep IST date keys independent of locale-formatted display text.
---

Construct machine-readable date keys from explicit Gregorian year/month/day parts with Latin digits and the required timezone. Never assume a locale such as en-CA guarantees ISO date ordering or separators.

**Why:** An isolated reproduction showed that a slash-formatted date fed into hyphen-based date arithmetic produces an invalid date and a rendering RangeError. JSX expressions inside a hidden Modal can execute during its parent's initial render, before the user opens the calendar. This reproduced a code defect; it did not establish the affected phone's actual exception.

**How to apply:** Preserve Asia/Kolkata for booking date keys and keep human-readable formatting separate. Inspect hidden modal expressions when diagnosing screen-entry failures. Do not claim an affected-device crash is resolved solely from the isolated date reproduction.
