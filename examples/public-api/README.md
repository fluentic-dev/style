# Public API playground

Open these files in a TypeScript editor after building the package. Hover a variable, request
completion inside a string, or type a dot after a builder call. No dev server is needed.

From the repository root, run:

```sh
pnpm --filter @fluentic/style build
pnpm --filter @example/public-api typecheck
```

| File                                 | Try this                                                                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| [style.ts](src/style.ts)             | Compare `presetStyle`, `extendedStyle`, and `customStyle`. All display as `Style`, but only the latter two offer `.over()`.                          |
| [classname.ts](src/classname.ts)     | Complete the first argument of `panel.slot()` and then `.state()`. The first lists utilities, the second lists panel states.                         |
| [tailwind.ts](src/tailwind.ts)       | Compare `card`, `inferredCard`, and `explicitCard`. The extended transform accepts native CSS fields alongside theme tokens. Try `p-18` in `twcx()`. |
| [composition.ts](src/composition.ts) | Hover `mergedSlot` and `mergedPanel`. Both display as `Slot`. One keeps Tailwind methods and the other keeps `.keyboard()`.                          |
| [values.ts](src/values.ts)           | Compare `valueSlot` with `checkedSlot`. Only the latter retains `.dark()` and property checking.                                                     |
| [invalid.ts](src/invalid.ts)         | Remove one `@ts-expect-error` to see its diagnostic, then undo. This file is for type checking only.                                                 |

Use public package exports and relative imports ending in `.js` so the same examples work with
Bundler, Node16 and NodeNext resolution. Run `pnpm test:package` to check the files against a fresh
tarball outside the workspace. The package test also checks type names, call signatures, and completions.
