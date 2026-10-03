---
name: Stream participant provisioning
description: First-call reliability requires server-provisioned Stream identities before member references.
---

Provision both caller and recipient identities server-side before creating a
Stream call. Do not depend on either account having connected a client SDK,
initiated an earlier call, or appeared online. Send IDs only; no clinical data.

**Why:** Production calls passed the scheduled-time gate but failed with Stream
error code 4 because the recipient did not exist. Later successful calls made
the problem appear time-dependent even though the consultation was already
eligible. Extending the call window would not address this failure.

**How to apply:** Await idempotent participant provisioning before referencing
members in call creation, in both directions and when recovering an accepted
session. Preserve unique per-attempt call generations and the custom
installation-scoped ring/accept boundary; do not add Stream ringing in parallel.