---
"@fluentic/style": patch
---

Resolve extractor identifiers by lexical declaration identity, preserving shadowed parameters and runtime object-property references. Keep mutable module values, getters, and coercion at their original call sites while hoisting reusable style templates. Cover hoisting enabled and disabled with execution regressions for scope collisions, module initialization, closures, async functions, and generators.
