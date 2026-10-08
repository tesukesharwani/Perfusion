---
name: Path identifier encoding
description: Keep encoded router parameters distinct from raw domain identifiers and nested query-string encoding.
---

Treat an encoded route parameter and a raw domain identifier as different representations. Do not apply a single blanket encoding rule to both.

**Why:** The installed Wouter retains encoded path parameters, while generated SDK path clients interpolate identifiers verbatim. Assuming the router had already decoded them caused double-encoded requests for slash-containing identifiers.

**How to apply:** Check the installed router/client behavior before changing callers. Encode raw identifiers once for path segments; pass already encoded route parameters directly to verbatim SDK path clients. Decode safely for domain comparisons and query parameter values. A nested return URL has an additional query-string encoding layer; preserve that layer rather than treating it as accidental double encoding.
