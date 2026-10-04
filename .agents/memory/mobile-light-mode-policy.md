---
name: Mobile Light Mode policy
description: Mobile appearance must stay light until a complete Dark Mode design is approved.
---

The mobile app is Light Mode only for both Seekers and Providers. Do not add theme controls or allow saved preferences or phone/system appearance to activate a dark palette. Dark Mode may be re-enabled only when its actual design is ready and the user requests it.

**Why:** The user explicitly removed mode switching because the current Dark Mode is not ready. Merely hiding a control would leave existing saved preferences able to change the app.

**How to apply:** Maintain a central light-only app theme and native appearance override. Keep intentionally dark video/call surfaces separate from application Dark Mode. Do not apply this mobile-only policy to the web artifact unless requested. Guard native appearance setters on web: React Native Web lacks `Appearance.setColorScheme`.