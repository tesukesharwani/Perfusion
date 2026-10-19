---
name: Node worker CLI flags
description: Node stdin execution and worker-thread compatibility during focused, non-persistent checks.
---

Avoid stdin-only Node CLI flags when a check imports dependencies that create worker threads.

**Why:** In this Node/tsx runtime, `--input-type=module` is valid for the main stdin script but can be inherited by file-backed workers, causing a late process failure. Changing `process.execArgv` after startup may be too late for loader-created workers.

**How to apply:** For ephemeral checks, use ordinary stdin with an async function and dynamic imports, without `--input-type`. Judge success by the process exit status, not only a printed assertion summary.
