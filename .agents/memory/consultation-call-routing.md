---
name: Consultation call routing
description: Product decision for active consultation calling versus preserved cellular fallback capability.
---

Web and mobile consultation voice and video actions must use the ring/accept/decline/cancel flow. Stream Video is the default; Daily is available only as an explicit rollback option. Both sides enter media only after the recipient accepts; enforce that boundary when issuing Stream credentials or Daily tokens, not only in the client UI. On mobile, open media inside the app; voice mode starts with video off. Ward Contacts, callback fields, and the Twilio cellular bridge remain preserved but are not part of normal seeker/provider booking or calling UI.

**Why:** Cellular callback calling was intentionally paused without dismantling the stored data or backend capability, so it can be re-enabled later as an explicit fallback. Media credentials issued while ringing bypass the recipient's answer, even if the screen itself appears to wait. Earlier project notes described Daily as the default, but the current server defaults to Stream.

**How to apply:** New seeker/provider call controls must ring the other participant before entering media, must not invoke the legacy booking cellular-call endpoint, and must not depend on a callback number. Keep call transitions and delayed cleanup tied to the specific call generation so a stale accept or timer cannot affect a redial. Mobile call screens need explicit camera/microphone permission handling and an in-app leave path.

Selected-installation identifiers are routing labels, not proof that an authenticated request came from a specific physical device. Provider-to-seeker incoming delivery should fail closed when the chosen installation is unavailable, but this shared-login design is not tamper-proof per-device authentication.

**Why:** Everyone uses the same seeker account; a client with that account can submit an installation identifier belonging to another registered staff device. Preventing accidental account-wide ringing and preventing deliberate device impersonation are different guarantees.

**How to apply:** Keep provider-to-seeker incoming events and push scoped to the booking's chosen installation while preserving provider-side call behavior. Do not claim physical-device identity verification without adding a separate enrollment proof and server-side binding.

Unanswered-call alerts belong to the recipient, never to the caller of that outgoing call. Treat server-confirmed ringing expiry as missed; an explicit Decline or caller cancellation is not missed. Passive OS/browser notification dismissal must not act as Decline.

**Why:** The missed-call feature was requested specifically for the person who did not answer, while preserving existing explicit call actions. Notification visibility and call acceptance are different states.

**How to apply:** Retain the selected seeker installation's scope for missed-call history and delivery. Do not infer missed calls from terminal events broadcast to both participants, and do not alter ringing durations without a separate product decision.

Missed-call history belongs inside the existing Dashboard bell for seekers and
providers, not in Profile or a separate floating notice.

**Why:** On 2026-10-03 the user explicitly requested one notification entry point
and removal of the broken Profile Missed Calls section, while retaining existing
callback confirmations and consultation notifications.

**How to apply:** Reuse the server's recipient/installation-scoped missed-call
inbox, show actual callers and times, and derive unread badges from real records.
Keep loading/error states independent so an inbox failure does not hide existing
confirmation or consultation information.

Mobile-started calls use a 45-second unanswered ringing window; Web-started calls retain five minutes. This is a call-session rule, so simultaneously ringing Provider Web devices share the Mobile-started expiry.

**Why:** The user approved aligning server expiry with the phone's existing 45-second timeout, including the effect on simultaneously ringing Provider Web sessions. A longer server deadline can leave an unanswered phone call classified as ringing until the caller cancels it.

**How to apply:** Use the established client identity, keep accepted-call duration separate, and preserve explicit decline/cancel semantics. This timing repair does not establish that push delivery or foreground notification presentation works.