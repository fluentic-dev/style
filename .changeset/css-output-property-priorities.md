---
"@fluentic/style": patch
---

Order overlapping CSS shorthands consistently across runtime and extraction, including border edges and aspects, grid placement, masks, logical properties, and vendor-prefixed longhands.

Use an options object for extracted CSS post-processing. Omitted and empty cssOutput skip Lightning CSS. Use `{ targets: "defaults" }` for browser compatibility or `{ minify: true }` for minification. Browserslist is now a direct plugin dependency.

Preserve extracted token bindings across production entry points and fix static style merging with custom selector names.
