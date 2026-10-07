---
name: Browser verification runtime
description: Documented testing-helper support can differ from the active runtime; keep UI-only checks isolated from app authentication and real data.
---

The testing helper's documented `testing` configuration was rejected by the workspace runtime on 2026-10-07. Recheck current support rather than assuming the helper is available or that browser verification is impossible.

**Why:** The skill and active callback disagreed during Web styling verification. Existing Chromium tools still allowed browser checks without installing app dependencies or changing authentication.

**How to apply:** If the helper is unavailable, use existing browser tooling. When using browser-only API fixtures, block real writes and report that live signed-in/backend outcomes were not verified. Never ship an authentication bypass or change application logic to accommodate incomplete fixtures.
