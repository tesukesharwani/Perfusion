---
name: Shared availability compatibility
description: Shared weekly schedule compatibility and the approved scope of Web Profile availability management.
---

Mobile New Consultation consultant cards use Today/Tomorrow for the next scheduled slot in IST; later slots show their actual weekday/date and start time. These are presentation labels, never replacement booking values.

**Why:** The user explicitly requested relative next-slot labels while prohibiting changes to availability calculation, next-slot selection, booking, or other cards.

**How to apply:** Use the original structured slot date/start and the existing Asia/Kolkata calendar helpers. Keep the original appointment label and slot object intact for booking. Do not broaden this formatting change to Web or other mobile card types.

Mobile and Web must read and write the same consultant schedule. When Mobile turns a day off, retain its windows for later re-enabling but exclude them from server-computed bookable slots. Do not infer day-off from an empty schedule or erase Web-written windows.

**Why:** The user explicitly considers the Web availability flow correct and wants Mobile connected to it without changing Web behavior. The legacy schedule also has fallbacks; stale fallback windows can resurface after deleting the last Mobile window unless Mobile clears them when it takes ownership of that schedule.

**How to apply:** When adding schedule formats or availability computations, test Web-written weekly series and overrides alongside Mobile on/off and paused windows. Keep Web response behavior unchanged except for the shared schedule's intended availability effects; prefer additive flags over a replacement model.

Web availability management belongs in the individual Consultant Profile, with one selected weekday visible and an explicit copy-to-all-days draft action. Hide Dashboard Availability, retaining its implementation. Hospital Providers' Services editor and Admin editing remain unchanged.

**Why:** The user approved this limited Dashboard/Profile scope rather than relocating hospital Providers' per-consultant management into Profile.

**How to apply:** Keep the day-based editor opt-in on Web Profile. Preserve other weekdays when splitting shared windows, retain pause/off flags and date-specific overrides, and derive enabled weekdays from the whole week. Copy-to-all replaces weekly windows only after an explicit action and Save.