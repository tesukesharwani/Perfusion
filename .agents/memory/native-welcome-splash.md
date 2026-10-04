---
name: Native welcome splash limits
description: How to preserve a consistent branded launch across Android's native splash and the in-app welcome view.
---

Android's system splash shows a centered icon over a solid background; Expo's standard splash configuration cannot reproduce a full-height gradient or arbitrary bottom tagline layout. The native layer must use exactly Plum `#7A2E4D` and the approved HD mark only, with transparent safe-zone padding, no wordmark or tagline. Preserve the approved in-app gradient, full wordmark, and “Connecting care, Everywhere” tagline.

**Why:** The user explicitly chose two coordinated layers, superseding the earlier Coral native background and the proposed native-only approach. The intended effect is one continuous branded reveal. A full wordmark can be clipped by Android's system icon mask.

**How to apply:** Preserve existing startup checks and handoff timing; do not add a second timed splash or remove the in-app splash. Use the latest approved icon artwork and safe adaptive layers without low-resolution crops. Keep native light/dark launch backgrounds Plum. Native asset changes require a new native build; JavaScript changes alone do not replace an installed app's system splash. A browser preview is not evidence of a native transition; the requested launch recording must be from an actual device/build.

Preserve the supplied icon's rounded-box artwork; do not fill its corners with the gradient for shared or in-app display. Keep transparent outside corners for in-app branding. Separate platform-specific icon layers from that artwork where Android/iOS masking or opacity requires them.

**Why:** The user corrected the initial icon upload and explicitly rejected turning the rounded icon into a flat rectangle. The replacement transparent-mark upload contained visible artifacts; the user approved extracting a clean mark from the replacement icon instead.

**How to apply:** Optimize dimensions and PNG compression without redesigning the rounded icon or using the superseded mark. OS launchers control their own masks, so do not promise identical outer shapes on all phones. Asset replacement must not change the approved in-app splash or its startup behavior.