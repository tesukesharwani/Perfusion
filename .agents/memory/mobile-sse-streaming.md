---
name: Mobile SSE streaming
description: Consume existing authenticated server-sent events from the Expo React Native client without adding a separate event-stream dependency.
---

Expo React Native's XMLHttpRequest implementation delivers streamed chunks through progress events while accumulating them in responseText. This allows the mobile app to consume the existing SSE channel without a separate EventSource package.

**Why:** The call event channel is already the server-owned signaling source; a second signaling system or an unnecessary runtime dependency would add complexity.

**How to apply:** Send the existing session cookie and mobile-client header, parse only the unconsumed responseText suffix into complete SSE blocks, reconnect after disconnects, and match call updates by booking and session generation. Keep server-status queries as the fallback and source of truth.