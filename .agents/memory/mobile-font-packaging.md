---
name: Mobile font packaging
description: Expo Google Fonts barrel imports can package unused variants despite loading only selected weights.
---

Use weight-specific Expo Google Fonts imports rather than the package's main
entry point when preserving the existing mobile typography.

**Why:** Production Metro exports included unused font variants through the
barrel's asset requires. Removing an unused entry from useFonts alone did not
remove those assets from the native export.

**How to apply:** Keep the exact used font names and files. Validate the exported
asset list, not just JavaScript import usage. Exported byte savings are not an
APK/IPA size measurement; measure the native artifact separately.