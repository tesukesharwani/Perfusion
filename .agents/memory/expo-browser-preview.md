---
name: Expo browser route imports
description: Why native-only imports can break the Expo browser preview even on screens that never use them.
---

Expo Router loads route modules eagerly for web. A native-only SDK imported by a call route can crash the entire browser preview with `requireNativeComponent is not a function` even on a sign-in screen. Keep native call behavior, but isolate native-only imports behind platform-specific modules; web implementations should explain unsupported call functionality rather than pretending it works.

**Why:** The browser lacks native RTC view components, but installed Android/iOS builds need the real native call code. A runtime platform guard inside a route is too late if its top-level imports already evaluated.

**How to apply:** When native-only modules are introduced in routes, split their imports into native and web files at the module boundary. Verify both web preview and an Android bundle; this is for design preview, not a substitute for device testing of native calls.

## Shared workspace data

TypeScript resolving a shared data file does not prove Metro can bundle it. Arbitrary workspace data folders outside the Expo project may not be included in Metro's file map.

**Why:** A shared public-document JSON passed both clients' type checks and rendered on Web, but Expo's bundle failed to resolve it until its directory was explicitly watched.

**How to apply:** For shared assets outside registered workspace packages, add only the required data directory to Metro's watch folders, or use a properly linked package. Confirm the bundle itself, not just type checking.