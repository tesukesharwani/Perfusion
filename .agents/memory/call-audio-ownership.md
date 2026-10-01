---
name: Call audio ownership
description: Why speaker routing must follow the native call-session owner rather than Seeker/Provider role.
---

Determine audio ownership from the matching native call session, not the account role. Keep the native incoming call alive while Stream supplies media; select output through the actual owner and show the observed route, not an optimistic speaker icon.

**Why:** Outgoing callers use Stream's native audio manager, but recipients who answer through Expo CallKit/Telecom have an additional OS-owned audio session. Either role can be either participant. Stream's built-in cooperation recognizes CallingX, not Expo CallKit, and its setup can overwrite an ordinary prejoin Telecom flag.

**How to apply:** Preserve external ownership through SDK setup and teardown, acknowledge the native audio-queue handoff before joining, and finish retiring any late join before admitting a replacement. Do not end the native incoming session to work around routing conflicts. Native integration changes require a new installed build.

Explicit speaker-off on an iOS video call must account for both `defaultToSpeaker` and the speaker-defaulting `videoChat` mode while preserving Bluetooth options and microphone/session settings.

**Why:** Clearing the speaker override alone can leave video audio on the loudspeaker even when the command succeeds.

**How to apply:** Use receiver-compatible routing for the explicit off action and confirm the actual output. Recheck these native SDK assumptions when upgrading dependencies; a successful JavaScript check does not verify native routing.

The current Expo CallKit Telecom iOS pod also depends on LiveKit's WebRTC fork, while this app uses Stream's WebRTC fork. The CallKit package directs integrators to replace an existing React Native WebRTC fork, not install both.

**Why:** Adding LiveKit WebRTC beside Stream WebRTC creates two native WebRTC stacks and violates the package's documented integration constraint; CocoaPods needs the CallKit pods to build.

**How to apply:** Treat iOS CallKit prebuilds as blocked until the WebRTC ownership is deliberately resolved. Do not add LiveKit WebRTC as a quick peer-dependency fix to a Stream app.