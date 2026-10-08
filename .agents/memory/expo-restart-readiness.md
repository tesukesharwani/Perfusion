---
name: Expo restart readiness
description: Managed workflow restart success can be misleading when an old Metro child retains the port.
---

A managed Expo workflow can report a successful restart because an old Metro listener still serves its port, while the newly launched Expo process waits at an alternate-port prompt.

**Why:** A Metro child survived a workflow restart in this workspace, masking the new process's blocked startup.

**How to apply:** Confirm the new Metro startup in workflow logs, not just the workflow status. Preserve the artifact-assigned port rather than accepting an alternate port; resolve a verified stale listener without changing routing or application code.
