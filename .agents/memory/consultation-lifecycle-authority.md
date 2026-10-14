---
name: Consultation lifecycle authority
description: Server-owned schedule timing and persisted pause semantics for consultations.
---

Consultation availability is derived on the server from the explicit appointment date/time in IST: Scheduled becomes Ongoing at the saved start, and Completed at start plus 24 hours. Persist provider pause/resume in the existing booking status; do not add a second lifecycle flag or trust client timers. Weekday-only, emergency, or otherwise unresolvable slots fail closed rather than inventing a start time. Legacy call/video flags must not become a competing authority; keep upload and Clinical Advisory behavior separate.

Availability windows are not reservations. The existing consultation flow does not define which booking states or overlapping appointment windows block another booking. Do not add booked-slot exclusion or conflict rejection until that policy is explicit and enforced server-side, including concurrent booking attempts.

**Why:** The shared web/mobile API and call gates must agree on the same server-clock lifecycle, and guessing a date could expose calls or writable records at an unsafe time.

**How to apply:** Keep lifecycle derivation in the API. Any compatibility responses or controls that still use legacy call/video fields should reflect or transition the same status, while preserving existing ring/accept routing and unrelated upload/advisory data. Before implementing slot conflicts, agree on blocking statuses, time-window overlap rules, legacy schedule parsing, and race-safe booking enforcement.

The user approved bringing Web call controls into alignment with Mobile without modifying Mobile or the shared backend. Preserve the existing scheduled-start definition of the 24-hour lifecycle; do not reinterpret "call-start" as the first answered media call.

**Why:** Mobile already behaves correctly for the user, and Web's legacy slot-end and post-summary gates must not introduce a different clock.

**How to apply:** Reuse lifecycle-aware existing responses and pause/resume APIs on Web. Independent voice/video switches must not compete with consultation status; upload access remains separate.

Treat the exact locale-formatted appointment label as a compatibility contract until schedules have a structured persisted timestamp. Reject newly generated slots at booking time if the lifecycle parser cannot read them, while preserving parsing of already saved labels.

**Why:** A valid en-IN label included punctuation after the month that the parser did not accept. The booking was saved, but the shared fail-closed result then disabled Case File writes, calls, and booked-slot exclusion together.

**How to apply:** When changing appointment formatting, test the formatter's exact saved output (including locale punctuation) against lifecycle and availability conflict checks. Do not loosen the failure policy for genuinely undated slots.

New routine consultation slots remain bookable only while the server time is strictly before 15 minutes after the actual scheduled start in IST. Reject new date-less legacy slot bookings; preserve saved bookings and do not change consultation duration or lifecycle transitions. Emergency-immediate bookings are not scheduled slots and remain outside this cutoff.

**Why:** The cutoff is exclusive at start plus 15 minutes, and weekday-only labels do not identify the actual appointment instant.

**How to apply:** Enforce the cutoff in shared slot generation and immediately before booking persistence. Keep client availability displays aligned, but leave lifecycle status timing unchanged.

The Web Seeker's same-day picker should offer remaining individual slots whose actual start is strictly after the current IST time. Do not expire a whole availability window because its opening time has passed. This visibility requirement does not authorize changing the API's existing booking grace period, slot duration/generation, or future-date choices.

**Why:** The user explicitly requested remaining choices within an active window while restricting the fix to Web slot visibility and preserving those other behaviors.

**How to apply:** Distinguish the provider's availability window from the actual appointment start, and distinguish visible future choices from server-side booking eligibility. Reuse existing server-generated choices rather than inventing a replacement scheduling policy.

Relative schedule labels (“Today” and “Tomorrow”) refer to IST calendar days, independently of the phone's timezone. Use the saved appointment date; never assign the viewing date or current year to an undated legacy slot. Relative labels are presentation only and must not replace persisted appointment labels.

**Why:** The user wants concise Dashboard date context without changing consultation scheduling or timezone handling. Phone-local date parsing can show a different day from the server-owned IST consultation schedule.

**How to apply:** Compare the saved schedule's IST date with the current IST date only to choose the relative label. Preserve emergency and unresolvable legacy handling, and keep display formatting out of sorting, status, and call authorization.