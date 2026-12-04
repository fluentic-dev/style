---
"@fluentic/style": patch
---

Use token CSS variables directly for token-valued properties and apply combineStyle overrides on consuming elements. Overrides share one token value per element and inherit into descendants; dynamic non-token values retain property-local variables.

Reduce extracted CSS output by grouping consecutive rules in the same layer and emitting one ordered layer declaration. Preserve important sublayer reservations so late-loaded rules keep their cascade precedence.

Order overlapping border shorthands consistently in development and extracted CSS. Edge shorthands precede color, style, and width overrides. Individual edge longhands win last. Extend ordering to nested grid and mask properties, logical borders, reset declarations, and vendor-prefixed properties.

Preserve extracted token bindings across package entry points and fix static style merging with custom selector names.

Use object options for extracted CSS processing. Omitted or empty cssOutput skips Lightning CSS. Resolve browser target queries with Browserslist and allow minification alone.
