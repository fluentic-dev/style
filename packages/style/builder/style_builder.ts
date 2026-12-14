import type { StyleTransform } from '../style';
import type { StyleObject } from '../style/types';
import { traceMarker } from '../utils/trace';
import {
  BUILDER_CALLSITE,
  BUILDER_SELECTOR,
  BUILDER_SLOT_ID,
  BUILDER_STATE,
  type BuilderCallsite,
  createScopeData,
  createScopeTargetData,
  createSelectorData,
  createSelectorOverrideData,
  createSlotData,
  createSlotOverrideData,
  createStyleData,
  type DebugData,
  getDebugCallsiteId,
  getTraceCallsiteId,
  isDebugData,
  isStyleData,
  type ScopeData,
  type SelectorData,
  type SelectorOverrideData,
  type SlotData,
  type StyleData,
} from './data';
import { mergeScopeData, type ScopeItems } from './data/merge/scope';
import { type ManualSelectorInput, normalizeManualSelectors } from './selector_override';
import { mergeSelectorOverrideData, mergeSlotData, mergeSlotOverrideData, mergeStyleData } from './style_data';
import {
  adaptStyleInput,
  createDefaultFnResult,
  createScopeFns,
  createStyleFns,
  type StyleInputAdapter,
} from './style_fns';
import type {
  ScopeBuilder,
  SelectorBuilder,
  SelectorOverrideBuilder,
  SelectorsRecord,
  SlotBuilder,
  StyleBuilder,
} from './types';
import type { ScopeSelfFn, SlotSelfFn, StyleSelfFn } from './types/fns';
import { FnPrefixScope, FnPrefixSelector, FnPrefixSlot, FnPrefixStyle, resolveCallsite, transformStyle } from './utils';

export function createStyleBuilder<Style, Selectors extends SelectorsRecord>(
  selectors: Selectors,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
) {
  type StyleFn<Style> =
    & StyleSelfFn<Style, Selectors>
    & StyleBuilder<Style, Selectors>;

  const fns = createStyleFns(
    mergeStyleData,
    selectors,
    FnPrefixStyle,
    transform,
    null,
    adapt,
  );

  const fn = (style?: StyleObject, debug?: DebugData) => {
    if (isDebugData(style) && debug === undefined) {
      debug = style;
      style = undefined;
    }

    const callsite = resolveCallsite(debug);

    const data = mergeStyleData(
      createStyleData(callsite),
      callsite,
      style ? transformStyle(style, transform) : null,
      debug ?? null,
      null,
      null,
    );

    return createDefaultFnResult(data, fns);
  };

  const result = adaptStyleInput(fn, adapt);
  traceMarker(result, adapt ? 'className' : 'style');

  return result as unknown as StyleFn<Style>;
}

// Fallback IDs must be unique across factories when stack traces are unavailable.
let slotIdCounter = 0;

export function createSlotBuilder<Style, Selectors extends SelectorsRecord>(
  selectors: Selectors,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
) {
  type SlotFn<Style> =
    & SlotSelfFn<Style, Selectors>
    & SlotBuilder<Style, Selectors>;

  const overrideFns = createStyleFns(
    mergeSlotOverrideData,
    selectors,
    FnPrefixSlot,
    transform,
    null,
    adapt,
  );

  const fns = createStyleFns(
    mergeSlotData,
    selectors,
    FnPrefixSlot,
    transform,
    (data, resultFns) => createCallableSlot(data, resultFns, overrideFns, transform, adapt),
    adapt,
  );

  const fn = (style?: StyleObject, debug?: DebugData) => {
    if (isDebugData(style) && debug === undefined) {
      debug = style;
      style = undefined;
    }

    const callsite = resolveCallsite(debug);

    let slotId: string | null = null;

    if (debug) {
      slotId = getDebugCallsiteId(debug);
    }

    if (!slotId && callsite) {
      slotId = getTraceCallsiteId(callsite);
    }

    if (!slotId) {
      slotId = (slotIdCounter++).toString();
    }

    const data = mergeSlotData(
      createSlotData(callsite, slotId),
      callsite,
      style ? transformStyle(style, transform) : null,
      debug ?? null,
      null,
      null,
    );

    return createCallableSlot(data, fns, overrideFns, transform, adapt);
  };

  const result = adaptStyleInput(fn, adapt);
  traceMarker(result, 'slot');

  return result as unknown as SlotFn<Style>;
}

export function createSelectorBuilder<Style, Selectors extends SelectorsRecord>(
  selectors: Selectors,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
) {
  type SelectorFn = {
    (selector: ManualSelectorInput): SelectorBuilder<Style, Selectors>;
    (
      selector: ManualSelectorInput,
      style: StyleObject<Style> | StyleData<Style>,
    ): SelectorOverrideBuilder<Style, Selectors>;
  };

  const fns = createStyleFns(
    mergeSelectorOverrideData,
    selectors,
    FnPrefixSelector,
    transform,
    (data, resultFns) => createCallableSelectorOverride(data, resultFns, transform, adapt),
    adapt,
  );

  const fn = (
    selector: ManualSelectorInput,
    style?: StyleObject<Style> | StyleData<Style>,
    debug?: DebugData,
  ) => {
    if (isDebugData(style) && debug === undefined) {
      debug = style;
      style = undefined;
    }

    const callsite = resolveCallsite(debug);
    const manualSelectors = normalizeManualSelectors(selector);
    const target = createCallableSelector(
      createSelectorData(callsite, manualSelectors),
      fns,
      transform,
      adapt,
    );

    if (style === undefined) return target;
    return target(style, debug);
  };

  const result = adapt
    ? (selector: ManualSelectorInput, ...args: unknown[]) => {
      if (args.length === 1 && isDebugData(args[0])) return fn(selector, undefined, args[0]);
      const target = fn(selector);
      return args.length ? Reflect.apply(target, undefined, args) : target;
    }
    : fn;
  traceMarker(result, 'style.selector');

  return result as unknown as SelectorFn;
}

export function createScopeBuilder<Selectors extends SelectorsRecord>(
  selectors: Selectors,
) {
  type ScopeFn =
    & ScopeSelfFn<Selectors>
    & ScopeBuilder<Selectors>;

  const fns = createScopeFns(selectors, FnPrefixScope, cloneScope);

  const fn = (items?: ScopeItems, debug?: DebugData) => {
    if (isDebugData(items) && debug === undefined) {
      debug = items;
      items = undefined;
    }

    const callsite = resolveCallsite(debug);

    const scope = createCallableScope(createScopeData(callsite), fns);

    if (!items) return scope;

    const data = mergeScopeData(
      scope,
      callsite,
      items,
      debug ?? null,
      null,
      null,
    );

    return data;
  };

  traceMarker(fn, 'scope');

  return fn as unknown as ScopeFn;
}

function createCallableSelectorOverride<Style, Selectors extends SelectorsRecord>(
  data: SelectorOverrideData<Style>,
  fns: Record<string, Function>,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
): SelectorOverrideBuilder<Style, Selectors> {
  const callable = createSelectorCall(data, fns, transform, adapt) as unknown as SelectorOverrideBuilder<
    Style,
    Selectors
  >;

  traceMarker(callable, 'selector.override');
  Object.setPrototypeOf(callable, fns);
  Object.assign(callable, data);
  return callable;
}

function createCallableSelector<Style, Selectors extends SelectorsRecord>(
  data: SelectorData<Style>,
  overrideFns: Record<string, Function>,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
): SelectorBuilder<Style, Selectors> {
  const callable = createSelectorCall(data, overrideFns, transform, adapt) as unknown as SelectorBuilder<
    Style,
    Selectors
  >;

  traceMarker(callable, 'selector');
  Object.setPrototypeOf(callable, overrideFns);
  Object.assign(callable, data);
  return callable;
}

function createSelectorCall<Style>(
  data: SelectorData<Style> | SelectorOverrideData<Style>,
  overrideFns: Record<string, Function>,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
) {
  return adaptStyleInput((style?: StyleObject<Style> | StyleData<Style>, debug?: DebugData) => {
    if (isDebugData(style) && debug === undefined) {
      debug = style;
      style = undefined;
    }

    const callsite = resolveCallsite(debug);

    const overrideData = mergeSelectorOverrideData(
      createSelectorOverrideData(callsite, data[BUILDER_SELECTOR]),
      callsite,
      style ? isStyleData(style) ? style : transformStyle(style, transform) : null,
      debug ?? null,
      null,
      null,
    );

    return createCallableSelectorOverride(overrideData, overrideFns, transform, adapt);
  }, adapt);
}

function createCallableSlot<Style>(
  data: SlotData<Style>,
  fns: Record<string, Function>,
  overrideFns: Record<string, Function>,
  transform: StyleTransform<Style> | null,
  adapt?: StyleInputAdapter,
): SlotData<Style> {
  const slotId = data[BUILDER_SLOT_ID];

  const callable = adaptStyleInput((style?: StyleObject, debug?: DebugData) => {
    if (isDebugData(style) && debug === undefined) {
      debug = style;
      style = undefined;
    }

    const callsite = resolveCallsite(debug);

    const overrideData = mergeSlotOverrideData(
      createSlotOverrideData(callsite, slotId),
      callsite,
      style ? transformStyle(style, transform) : null,
      debug ?? null,
      null,
      null,
    );

    return createDefaultFnResult(overrideData, overrideFns);
  }, adapt) as unknown as SlotData<Style>;

  traceMarker(callable, 'slot.override');
  Object.setPrototypeOf(callable, fns);
  Object.assign(callable, data);
  return callable;
}

function createCallableScope(
  data: ReturnType<typeof createScopeData>,
  fns: Record<string, Function>,
): ScopeData {
  const scope = ((slot: SlotData<any>) => {
    return createScopeTargetData(scope as ScopeData, slot);
  }) as ScopeData;

  traceMarker(scope, 'scope.target');
  Object.setPrototypeOf(scope, fns);
  Object.assign(scope, data);

  return scope;
}

function cloneScope(
  source: ScopeData,
  callsite: BuilderCallsite | null,
) {
  const scope = createCallableScope(
    createScopeData(callsite ?? source[BUILDER_CALLSITE]),
    Object.getPrototypeOf(source),
  );

  scope[BUILDER_STATE].items = source[BUILDER_STATE].items.slice();
  scope[BUILDER_STATE].lookup = Object.assign(Object.create(null), source[BUILDER_STATE].lookup);

  return scope;
}
