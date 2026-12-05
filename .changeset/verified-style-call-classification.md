---
"@fluentic/style": patch
---

Fix development debug metadata being appended to unrelated calls, including translation calls in files that also import a registered style function. Determine call ownership from lexical bindings, recognized style operations, and verified slot, selector, and token references instead of export status or surrounding scope arguments. Preserve shadowed imports and leave unknown methods and token getters unchanged.

Harden extraction so ordinary objects with a `slotId` property, unrelated members of imported slots, and failed expressions cannot be mistaken for slot overrides. Restrict selector operations to configured methods. Apply the same lexical import checks when adding stable token and at-rule identities.
