---
name: Expo preview capture timing
description: Distinguish a root-route startup frame from a completed public-screen render when interpreting Expo screenshots.
---

A blank Expo root-route screenshot is not sufficient evidence of a persistent
runtime failure, nor is a direct-route success proof of cold-start correctness.
An Expo web preview also cannot exercise Android's native document picker or
its activity-return and process-restoration behavior.

**Why:** Root captures during fonts/auth/router initialization returned blank while
later console logs showed login rendering; the public login route rendered in a
separate capture. No device launch latency or native picker lifecycle was measured.

**How to apply:** Check runtime logs and a known public route when interpreting a
blank root capture. Keep cold-start and signed-in/device verification explicitly
separate. For Android picker bugs, verify on a signed-in Android build with real
documents; do not infer native lifecycle behavior from a web preview.