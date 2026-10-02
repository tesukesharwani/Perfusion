---
name: Expo preview capture timing
description: Distinguish a root-route startup frame from a completed public-screen render when interpreting Expo screenshots.
---

A blank Expo screenshot is not sufficient evidence of a persistent runtime
failure. Captures during startup can show blank, splash, or app content frames;
a direct-route success also does not prove cold-start correctness. An
unauthenticated browser may log a 401 for protected data without that alone
proving a render failure. Expo web cannot exercise Android's native document
picker or its activity-return and process-restoration behavior.

**Why:** Expo preview captures during fonts/auth/router initialization have
alternated between blank and splash frames while JavaScript startup logs were
present; a signed-out preview also returned 401 for protected data. No device
launch latency or native picker lifecycle was measured.

**How to apply:** Check runtime logs and a known public route when interpreting a
blank capture, and distinguish expected unauthorized API responses from client
render errors. Keep cold-start and signed-in/device verification explicitly
separate. For Android picker bugs, verify on a signed-in Android build with real
documents; do not infer native lifecycle behavior from a web preview.