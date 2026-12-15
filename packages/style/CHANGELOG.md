# @fluentic/style

## 0.1.0-beta.25

### Patch Changes

- Match custom style factories by resolved file with `importSources.file` and optional `root`. File matches take precedence over `source`, which still supports strings, globs and regular expressions. Custom checks now receive the importer path and a lazily resolved file path.
- fe3ebc0: Extract local arrays of built styles passed directly to `style.merge()`, `cx.merge()`, or chained `.merge()` calls, including arrays declared with `as const`. Resolve the array’s styles in their original scope and preserve the target slot’s identity so its scoped overrides are emitted. Keep arrays immutable and use them directly in merge calls for static extraction.
- Reduce the extracted runtime bundle by sharing cache and token resolution logic and allowing unused builder symbols to be removed during bundling.

## 0.1.0-beta.24

### Patch Changes

- Show compact names for inferred style, slot, scope, selector, sheet, and class-name results while preserving each factory’s property and selector checks. Keep Tailwind theme details out of transform and configuration hovers. Export non-generic value types for sharing results across factories without exposing selector chains.

  Add slots, scopes, manual selectors, and static merging to class-name factories. Both factory kinds accept built styles and readonly arrays from any factory in a single merge call. The result keeps the target’s selectors and slot identity. For production extraction in beta.24, register custom factories through `importSources` and pass arrays inline. Named styles work individually, but a named array can leave the merge unextracted.

  Include one internal type-only editor binding alongside the generated declarations to preserve local type names. Public type entry points still use generated declarations. Runtime dependencies are unchanged.

  Fix stale production styles in Vite and Farm by including extracted CSS in content hashes. Preserve extracted styles with Vite CSS splitting disabled and give standalone Farm stylesheets content-based filenames.

## 0.1.0-beta.23

### Patch Changes

- Fix development debug metadata being appended to unrelated calls, including translation calls in files that also import a registered style function. Determine call ownership from lexical bindings, recognized style operations, and verified slot, selector, and token references instead of export status or surrounding scope arguments. Preserve shadowed imports and leave unknown methods and token getters unchanged.

  Harden extraction so ordinary objects with a `slotId` property, unrelated members of imported slots, and failed expressions cannot be mistaken for slot overrides. Restrict selector operations to configured methods. Apply the same lexical import checks when adding stable token and at-rule identities.

## 0.1.0-beta.22

### Patch Changes

- Resolve extractor identifiers by lexical declaration identity, preserving shadowed parameters and runtime object-property references. Keep mutable module values, getters, and coercion at their original call sites while hoisting reusable style templates. Cover hoisting enabled and disabled with execution regressions for scope collisions, module initialization, closures, async functions, and generators.

## 0.1.0-beta.21

### Patch Changes

- Order overlapping CSS shorthands consistently across runtime and extraction, including border edges and aspects, grid placement, masks, logical properties, and vendor-prefixed longhands.

  Use an options object for extracted CSS post-processing. Omitted and empty cssOutput skip Lightning CSS. Use `{ targets: "defaults" }` for browser compatibility or `{ minify: true }` for minification. Browserslist is now a direct plugin dependency.

  Preserve extracted token bindings across production entry points and fix static style merging with custom selector names.

## 0.1.0-beta.20

### Patch Changes

- Use token CSS variables directly for token-valued properties and apply combineStyle overrides on consuming elements. Overrides share one token value per element and inherit into descendants; dynamic non-token values retain property-local variables.

  Reduce extracted CSS output by grouping consecutive rules in the same layer and emitting one ordered layer declaration. Preserve important sublayer reservations so late-loaded rules keep their cascade precedence.

## 0.1.0-beta.19

### Patch Changes

- Keep development priority-group style tags and insertion caches when lower-priority rules arrive after selector or global sheets. Isolate priority tag pools in layer mode, cache sort-group lookups and layer-order metadata, and update each touched sourcemap once per flush instead of rebuilding previously inserted rules.

  Export `CSSPropertiesRaw` as the upstream `CSS.Properties<string | number>` type and use it for style and class-name transformer output, retaining numeric lengths. Update the direct `csstype` dependency to `^3.2.4` so consumers can resolve future 3.x definitions without a Fluentic release; existing lockfiles still require dependency updates.

## 0.1.0-beta.18

### Patch Changes

- Enable persistent production transform caching by default, with content and resolution validation across dependency chains, compiler versions, and configuration changes. Restore immutable tracer syntax metadata across builds and safely reuse evaluated imports within a build. Configure caching with `cache: { persistent, dynamicConfig, version, location }`. Persistence and callback source fingerprinting default to enabled; change `cache.version` when captured or external callback inputs change. The former `persistentCache` and plugin `cacheDir` options are removed.

  Cache and replay check warnings and failures, including code frames, with dependency and severity invalidation. Preserve collected CSS when restoring transforms and avoid unnecessary production source-map callbacks in the Vite adapter. Add regression coverage for stale dependencies, changed resolution, corrupt caches, process restarts, lazy exports, and circular imports.

  Preserve callable token types when existing tokens are passed to `createTokens`.

## 0.1.0-beta.17

### Patch Changes

- Reduce build-time work by evaluating local bindings and imported exports only when style compilation needs them. Preserve declaration environments, cycle handling, and transitive dependency invalidation, reuse dependency hashes within a compilation, and skip runtime-import rewriting when it is unnecessary.

  Add includePackages and excludePackages options for exact npm package names. Package exclusions take precedence over package inclusions, matching inclusions override file patterns for JavaScript and TypeScript files, and unmatched files retain existing filter behavior. Adapt package rules and defaults to Vite's native transform-hook filters while retaining the shared compatibility check.

## 0.1.0-beta.16

### Patch Changes

- Export the JSX import-source base paths so automatic JSX compilation can fall back to Fluentic's wrapped createElement when a key follows spread props. Preserve CSS prop handling and route the plugin fallback to development, production, and React Server Component runtimes, with generated TypeScript declarations.

## 0.1.0-beta.15

### Patch Changes

- Add global selector sheets with immediate client injection, static extraction, and Next.js RSC development transport. Sort whole global sheets by `order` (default `0`), retaining discovery order for ties, across runtime, extracted CSS, server seeds, and client adoption.

  Rename the local sheet `weight` option to `specificity`, defaulting to `1`; use `0` for a zero-specificity `:where(...)` anchor. Local sheets remain unlayered by default. `layer: true` shares ordinary style layers, absolute names stay literal, and relative names only receive an enabled main-layer prefix. The legacy `css.layer.sheet` setting no longer enables sheet layers.

  Place managed important sheet declarations in a first `<resolved-layer>.important` child; `style.important(value, true)` retains native layer placement. Preserve rule ordering and debug metadata through streaming, hydration, navigation, and HMR. Update client and Next.js examples and add a dedicated ordering guide.

  Support configurable runtime stylesheet documents, including disabling injection and reinserting cached styles when changing documents. Add generated bundle reports and a release gate that rejects stale measurements and documentation.

## 0.1.0-beta.14

### Patch Changes

- Compile token factories at their definitions and preserve token references in extracted styles. Token groups become nested objects of extracted token leaves; value scales use a small precompiled lookup helper. Standalone getToken calls now receive CSS-variable metadata, including values imported through re-exports.

  Named tokens now use global, hash-free CSS variable names derived from their explicit namespace and property path, independent of tokenNameFormat and hashLength. Rebuild all consumers together and update external CSS references to the new names. Path segments escape punctuation to avoid collisions.

- Use native TypeScript 7.0.2 for workspace checks and declaration emission, with TypeScript 6.0.2 API compatibility for tooling. Validate packed declarations with both TypeScript 5.9 and 7.

## 0.1.0-beta.13

### Patch Changes

- Allow individual `createSheet` calls to select named cascade layers. Absolute names such as `reset` are used as written; names beginning with `.` are prefixed with `css.layerNamespace`. Preserve selector scoping and boolean options across compiler extraction, browser runtime, and server rendering. Explicit entries in `css.layers` control named layer order without duplicates at `$layer`.

  Fix compiler extraction of inline curried selector calls such as `style.selector('h1')({ fontSize: '1.5rem' })`, including chained conditions. Prefer the direct second-argument form for inline styles; both forms remain supported.

  Add scoped reset documentation and packed declaration consumer checks for string layer options. Use Node's URL type explicitly in Node-only test/build files to keep release validation compatible with the installed Node declarations.

## 0.1.0-beta.12

### Patch Changes

- Publish generated TypeScript declarations for every public type entry point instead of exposing implementation sources to consumer type checking. Preserve compiled runtime exports and support strict consumers using Bundler, Node16, and NodeNext resolution. Make Babel and its public declaration dependency explicit compiler dependencies. Correct Solid JSX module augmentation without replacing framework types, and declare Solid as an optional integration peer. Keep static value evaluation on runtime exports. Add packed-package compatibility checks and document the release workflow.

## 0.1.0-beta.11

### Patch Changes

- Fingerprint the finished Turbopack stylesheet so Next.js serves a new CSS URL when extracted styles change.

## 0.1.0-beta.10

### Patch Changes

- Improve selector-sheet cascade control and important-value guidance.

  - Keep `createSheet(...)` output unlayered by default so selector sheets can override unlayered third-party CSS, while allowing global `css.layer.sheet` and per-sheet `layer` opt-in through the derived `<layerNamespace>.sheet` layer.
  - Add `createSheet({ layer, weight }, items)` so individual sheets can override layer participation and deliberately increase their generated anchor specificity.
  - Preserve Fluentic's intended rule priority for `style.important(...)` when cascade layers reverse important declaration order.
  - Add opt-in `check.important.rawValue` and `check.important.outsideSheet` compiler/runtime checks with `warn` and `error` modes.

## 0.1.0-beta.9

### Patch Changes

- 0309b3b: Resolve TypeScript path aliases when statically extracting imported theme
  values. Imported `createValues(...)` palettes referenced through `tsconfig`
  paths now extract correctly, including in React Server Component production
  builds.

## 0.1.0-beta.8

### Patch Changes

- Improve Next.js RSC development CSS stability.

  - Include imported `createValues(...)` and named-token `getToken(...)` values
    in RSC dev precollected CSS so initial server styles match the dev
    stylesheet.
  - Use stable project-relative callsites for RSC dev local CSS variables,
    including values imported from shared theme modules.
  - Include the installed package identity in the Next.js cache key so local
    tarball/package changes invalidate dev CSS caches.
  - Increase the default dev/debug hash suffix from 3 to 5 characters to avoid
    readable class-name collisions in large debug stylesheets while preserving
    explicit `hashLength` configuration.

## 0.1.0-beta.7

### Patch Changes

- Keep Preact and SolidJS JSX type augmentations opt-in so React projects using
  `@fluentic/style/plugin/jsx` no longer need optional framework peers installed.

  - Keep React JSX `css` prop types in the default package type bundle.
  - Add explicit `@fluentic/style/types/preact` and
    `@fluentic/style/types/solid` type entrypoints for Preact and SolidJS
    projects.
  - Document the required project-level declaration-file import and update the
    Preact and SolidJS examples.

## 0.1.0-beta.6

### Patch Changes

- 2bff82f: Improve css-prop adapters, class-name extraction, and Next.js build stability.

  - Preserve normal JSX prop precedence when compiling intrinsic `css` props through React, Preact, and Solid adapters.
  - Keep React `key` props outside generated css-prop spreads so list identity is preserved.
  - Improve React Server Component development handling for css-prop adapter imports, including client components.
  - Make class-name extraction produce stable debug hashes and better source locations for class-name utilities.
  - Add Tailwind class-name support for arbitrary text values such as `text-[13px]`, `text-[length:13px]`, and `text-[color:purple]`.
  - Improve Next.js integration for dev CSS delivery, Turbopack loader options, and production CSS precollection.
  - Add default export conditions for common package entry points.

## 0.1.0-beta.5

### Patch Changes

- Add attachable selector sheets for styling fixed third-party class names
  without emitting global CSS.

  - Add `style.selector(...)` selector targets and `createSheet(...)` from
    `@fluentic/style/css` for manual selector rules that still attach through
    generated Fluentic classes.
  - Support selector overrides and token overrides inside sheets so component
    wrappers can expose local third-party themes with the same shape as
    scoped style composition.
  - Add `&` and `&?` selector handling for attached-element and portal-friendly
    selector rules. Comma-separated selector strings are rejected; pass an
    array when a rule should target multiple selectors.
  - Add `createStyleTarget(...)` for applying style props to explicit DOM
    targets such as `document.body`, with shared-target reference counting for
    overlapping portal users.
  - Make `combineStyle(...)` compose sheets directly, and add
    `combineStyle.with(...)` plus array-only `combineStyle.multi(...)` for
    cache-friendly style and sheet composition.
  - Support selector sheet extraction, local token overrides, debug class
    names, source tracing, and sourcemap data across runtime and extracted
    builds.
  - Add Preact css-prop support with a `CssPropPresets.Preact` compiler
    preset, runtime adapters, JSX types, and a Vite example.
  - Keep plugin css-prop configuration focused on `CssPropPresets` instead of
    exporting each framework preset as a separate top-level plugin API.
  - Add `style.important(...)` and `className.important(...)` for interop cases
    that need emitted `!important` declarations, especially selector sheets
    wrapping third-party CSS.
  - Add `style.weight(...)` as the style-object counterpart to
    `className.weight(...)`.
  - Keep the extracted production runtime below 5 KB minified and gzipped with
    `combineStyle` included, and keep selector parsing helpers out of the
    extracted production entry.
  - Add a React Select third-party selectors example, Preact integration docs,
    and a clearer third-party styling guide for selector sheets, style targets,
    portal menus, and the new `combineStyle` helpers.

## 0.1.0-beta.4

### Patch Changes

- Slim the extracted production runtime token path and fix named token refs in token-bound extracted styles.

  - Keep token symbols, guards, naming, and extracted token helpers in builder/runtime internals instead of the public style token surface.
  - Split extracted combine, token resolution, CSS variable, scope, and debug config helpers so extracted builds retain less eager runtime code.
  - Make named tokens carry their extracted CSS variable name so production token bindings can reference named token values without compiler metadata errors.
  - Hide manual stable ids from the public token and theme factory types while preserving internal compiler-provided identities.
  - Add snapshot and runtime contract coverage for createToken, createTokens, createValues, createTheme, scopes, bindScope, combineStyle, and named-token refs in extracted output.
  - Keep the Parcel optimizer on Node's `Buffer` import path and declare the Parcel example polyfill dependency so workspace builds do not rely on Parcel auto-install.

## 0.1.0-beta.3

### Patch Changes

- fd4a705: Make production class names globally dedupe extracted rules by deriving callsite-local hashing from dev mode only. Keep debug class names configurable from plugin and runtime CSS options, with dev defaulting to readable names and production defaulting to compact hashes.

## 0.1.0-beta.2

This beta adds class-name style chains, Tailwind presets, and compiler support
for transform-driven styling.

### Highlights

- Add `createClassNameFn` for class-name-driven style builders.
- Support nested class-name values, conditional falsy entries, weighted
  class-name tokens, selector chaining, at-rules, and merges.
- Add compiler extraction for class-name style chains.
- Add Tailwind presets for both style-object and class-name authoring.
- Add `classNameTransform`, `classNameValue`, and transform metadata for
  preserving source class labels in emitted rules.
- Add named token compiler support for static extraction and theme override
  identity.
- Add configurable transform class-name formatting and hash length behavior for
  debug output.

## 0.1.0-beta.1

This patch beta improves typed selector authoring and documentation.

### Changes

- Add `createSelectorAssert` for typed custom selector validators.
- Keep the public beta API moving with small usability refinements after
  `0.1.0-beta.0`.

## 0.1.0-beta.0

### First Public Beta

Fluentic Style is now available as a public beta.

This release introduces the main React styling workflow for building component
systems: typed style objects, a JSX `css` prop, reusable component slots,
scoped themes and variants, design tokens, runtime atomic CSS injection, and
optional static CSS extraction for production builds.

Included in this beta:

- typed style objects with `style(...)`
- component styling targets with `style.slot(...)`
- scoped theme, variant, state, and media styles with `style.scope(...)`
- component-level style resolution with `combineStyle(...)`
- design tokens with `createToken(...)`
- theme overrides with `createTheme(...)`
- JSX `css` prop support for DOM and SVG elements
- runtime atomic CSS injection for development and dynamic styles
- optional build-time CSS extraction for static styles
- integrations for Vite, Webpack, Rspack, Farm, Parcel, and Next.js
- React Server Component-aware runtime entries
- development utilities for readable class names, source tracing, and style
  debugging

The core authoring model is ready for early users. During beta, package exports,
bundler plugin behavior, and advanced compiler features may still be refined
based on real project feedback.
