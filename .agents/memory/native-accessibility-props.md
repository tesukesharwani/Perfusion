---
name: Native accessibility prop compatibility
description: React Native accessibilityRole and web-style role accept different values; invalid native roles can throw outside JavaScript error handlers.
---

Do not treat React Native's `accessibilityRole` as interchangeable with web ARIA `role`. In the installed Android implementation, `status` is not a supported `accessibilityRole`; unsupported values throw from the native property setter.

**Why:** A dynamically mounted status label can introduce a native failure at the start of an otherwise unrelated operation. A JavaScript `try/catch` around that operation does not catch native view-property failures. This was established from source inspection, not an affected-device stack trace.

**How to apply:** For an Android status announcement, prefer a supported `accessibilityLiveRegion` value such as `polite`, preserving the label itself. Inspect the installed native enum rather than assuming a value in the separate `role` type also works as `accessibilityRole`.
