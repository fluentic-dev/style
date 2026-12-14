---
"@fluentic/style": patch
---

Extract local arrays of built styles passed directly to `style.merge()`, `cx.merge()`, or chained `.merge()` calls, including arrays declared with `as const`. Resolve the array’s styles in their original scope and preserve the target slot’s identity so its scoped overrides are emitted. Keep arrays immutable and use them directly in merge calls for static extraction.
