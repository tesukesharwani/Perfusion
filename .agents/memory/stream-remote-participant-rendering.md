---
name: Stream remote participant rendering
description: Select the peer video correctly and preserve camera opt-in in mobile Stream calls.
---

For two-party Stream consultations, render the main and compact video surfaces from remote-participant state, and render self-view from local-participant state. Never infer who is remote from participant-array position. Receiving peer video may reveal that video, but must not publish the local camera.

**Why:** The general participant list includes the local participant, so relying on its ordering can duplicate self-view as the other party. Automatically enabling the local camera when peer video appears can publish video without deliberate opt-in.

**How to apply:** When changing mobile call rendering, check the installed SDK hook semantics and preserve audio, existing no-video fallbacks, and explicit local camera control for both roles.