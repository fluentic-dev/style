---
"@fluentic/style": patch
---

Show compact names for inferred style, slot, scope, selector, sheet, and class-name results while preserving each factory’s property and selector checks. Keep Tailwind theme details out of transform and configuration hovers. Export non-generic value types for sharing results across factories without exposing selector chains.

Add slots, scopes, manual selectors, and static merging to class-name factories. Both factory kinds accept built styles and readonly arrays from any factory in a single merge call. The result keeps the target’s selectors and slot identity. For production extraction in beta.24, register custom factories through `importSources` and pass arrays inline. Named styles work individually, but a named array can leave the merge unextracted.

Include one internal type-only editor binding alongside the generated declarations to preserve local type names. Public type entry points still use generated declarations. Runtime dependencies are unchanged.

Fix stale production styles in Vite and Farm by including extracted CSS in content hashes. Preserve extracted styles with Vite CSS splitting disabled and give standalone Farm stylesheets content-based filenames.
