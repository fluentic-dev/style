import { DEV_CONFIG } from '../config/config/dev';
import type { Selector } from '../selector';
import type { StyleTransform } from '../style';
import type { StyleObject } from '../style/types';
import { symbol } from '../utils/symbol';
import { traceMarker } from '../utils/trace';
import {
  type BuilderCallsite,
  type BuilderData,
  type DebugData,
  isDebugData,
  isStyleData,
  type ItemSelector,
  mergeScopeData,
  normalizeSelectorArg,
  type ScopeData,
  type ScopeItems,
  SELECTOR_ARG,
  SELECTOR_ARGS,
  SELECTOR_AT_RULE,
  SELECTOR_CONTAINER,
  SELECTOR_MEDIA,
  SELECTOR_MERGE,
} from './data';
import { checkSelector } from './data/check_selector';
import type { MergeData } from './style_data';
import type { AtRuleStyleData, SelectorsRecord } from './types';
import { resolveCallsite, transformStyle } from './utils';

export const BUILDER_MERGE: unique symbol = symbol('builder.merge');

type Fns = Record<string, Function> & {
  [BUILDER_MERGE]?: Function;
};
type CreateFnResult<Data extends BuilderData> = (data: Data, fns: Fns) => Data;
type CloneScope = (
  source: ScopeData,
  callsite: BuilderCallsite | null,
) => ScopeData;
type CreateFn = (fns: Fns, fnName: string, selector: Selector) => Function | undefined;

export const createDefaultFnResult = <Data extends BuilderData>(data: Data, fns: Fns) => {
  return Object.assign(Object.create(fns), data);
};

export type StyleInputAdapter = (params: unknown[]) => [StyleObject, DebugData | undefined];

// Preserve selector arguments and media weights. Only the trailing utility list
// is transformed, so every builder shares the same identity and merge logic.
export function adaptStyleInput<F extends Function>(fn: F, adapt?: StyleInputAdapter, offset = 0, media = false): F {
  if (!adapt) return fn;
  return function(this: unknown, ...args: unknown[]) {
    const start = offset + (media && typeof args[0] === 'number' ? 1 : 0);
    return fn.call(this, ...args.slice(0, start), ...adapt(args.slice(start)));
  } as unknown as F;
}

export function createStyleFns<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  selectors: SelectorsRecord,
  fnPrefix: string,
  transform: StyleTransform | null = null,
  createFnResult: CreateFnResult<Data> | null,
  adapt?: StyleInputAdapter,
) {
  createFnResult = createFnResult || createDefaultFnResult;

  const fns = createFns(
    selectors,
    fnPrefix,
    (fns, fnName, selector) => {
      const fn = createStyleFn(mergeData, fns, createFnResult, fnPrefix, fnName, selector, transform);
      const key = selector.selector.trim();
      if (!adapt || key === SELECTOR_MERGE) return fn;
      const media = key.startsWith(SELECTOR_MEDIA) || key.startsWith(SELECTOR_CONTAINER);
      const arg = key.includes(key.startsWith(SELECTOR_AT_RULE) ? SELECTOR_ARGS : SELECTOR_ARG);
      return adaptStyleInput(fn, adapt, arg ? 1 : 0, media);
    },
  );

  fns[BUILDER_MERGE] = createMergeFn(mergeData, fns, createFnResult);

  return fns;
}

export function createScopeFns(
  selectors: SelectorsRecord,
  fnPrefix: string,
  cloneScope: CloneScope,
) {
  const fns = createFns(
    selectors,
    fnPrefix,
    (_fns, fnName, selector) => createScopeFn(fnPrefix, fnName, selector, cloneScope),
  );

  fns[BUILDER_MERGE] = createScopeMergeFn(cloneScope);

  return fns;
}

export function createFns(
  selectors: SelectorsRecord,
  fnPrefix: string,
  createFn: CreateFn,
) {
  const fns: Fns = {};

  Object.entries(selectors).forEach(([fnName, selector]) => {
    const fn = createFn(fns, fnName, selector);
    if (!fn) return;

    fns[fnName] = fn;

    traceMarker(fn, fnPrefix + fnName);
  });

  return fns;
}

function createStyleFn<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  fns: Fns,
  createFnResult: CreateFnResult<Data>,
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  transform: StyleTransform | null,
) {
  const selector = fnSelector.selector.trim();

  fnSelector = { ...fnSelector, selector };

  if (selector.startsWith(SELECTOR_AT_RULE)) {
    return createAtRuleFn(mergeData, fns, createFnResult, fnPrefix, fnName, fnSelector, transform);
  }

  if (selector.includes(SELECTOR_ARGS)) {
    return createArgsFn(mergeData, fns, createFnResult, fnPrefix, fnName, fnSelector, transform);
  }

  if (selector.includes(SELECTOR_ARG)) {
    return createArgFn(mergeData, fns, createFnResult, fnPrefix, fnName, fnSelector, transform);
  }

  if (selector !== SELECTOR_MERGE) {
    return createSimpleFn(mergeData, fns, createFnResult, fnSelector, transform);
  }

  return createMergeFn(mergeData, fns, createFnResult);
}

function createMergeFn<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  fns: Fns,
  createFnResult: CreateFnResult<Data>,
) {
  return function(this: Data, ...styles: unknown[]) {
    const last = styles[styles.length - 1];
    const debug = isDebugData(last) ? last : null;
    if (debug) styles.pop();
    const callsite = resolveCallsite(debug);
    let data = this;
    for (const style of styles) {
      for (const item of Array.isArray(style) ? style : [style]) {
        if (isStyleData(item)) data = mergeData(data, callsite, item, debug, null, null);
      }
    }
    return createFnResult(data, fns);
  };
}

function createAtRuleFn<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  fns: Fns,
  createFnResult: CreateFnResult<Data>,
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  transform: StyleTransform | null,
) {
  const isMedia = fnSelector.selector.startsWith(SELECTOR_MEDIA) ||
    fnSelector.selector.startsWith(SELECTOR_CONTAINER);
  const hasArg = fnSelector.selector.includes(SELECTOR_ARGS);

  const [before, after] = fnSelector.selector.split(SELECTOR_ARGS);

  type Params = [
    arg: string | string[],
    style: AtRuleStyleData,
    debug?: DebugData,
  ];

  type WeightParams = [weight: number, ...Params];
  type SelfParams = [style: AtRuleStyleData, debug?: DebugData];
  type WeightSelfParams = [weight: number, ...SelfParams];

  return function(
    this: Data,
    ...params: Params | WeightParams | SelfParams | WeightSelfParams
  ) {
    let arg: Params[0];
    let style: Params[1];
    let debug: Params[2];
    let weight: number | null = null;

    if (hasArg) {
      if (isMedia && typeof params[0] === 'number') {
        weight = (params as WeightParams)[0];
        arg = (params as WeightParams)[1];
        style = (params as WeightParams)[2];
        debug = (params as WeightParams)[3];
      } else {
        arg = (params as Params)[0];
        style = (params as Params)[1];
        debug = (params as Params)[2];
      }
    } else if (isMedia && typeof params[0] === 'number') {
      weight = (params as WeightSelfParams)[0];
      arg = fnSelector.selector;
      style = (params as WeightSelfParams)[1];
      debug = (params as WeightSelfParams)[2];
    } else {
      arg = fnSelector.selector;
      style = (params as SelfParams)[0];
      debug = (params as SelfParams)[1];
    }

    const callsite = resolveCallsite(debug);

    const args = Array.isArray(arg) ? arg : [arg];
    const items = Array.isArray(style) ? style : [style];

    let data = this;
    let selector: string;

    for (let i = 0, len = args.length; i < len; i++) {
      selector = args[i];

      if (hasArg && DEV_CONFIG.isCheckSelectorEnabled) {
        checkSelector(fnPrefix, fnName, fnSelector, selector);
      }

      selector = hasArg
        ? before + normalizeSelectorArg(selector) + after
        : selector;

      for (let j = 0, len = items.length; j < len; j++) {
        const item = items[j];
        data = mergeData(
          data,
          callsite,
          isStyleData(item) ? item : transformStyle(item as StyleObject, transform),
          debug ?? null,
          null,
          [weight !== null ? [selector, weight] : selector],
        );
      }
    }

    return createFnResult(data, fns);
  };
}

function createArgsFn<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  fns: Fns,
  createFnResult: CreateFnResult<Data>,
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  transform: StyleTransform | null,
) {
  const [before, after] = fnSelector.selector.split(SELECTOR_ARGS);
  const priority = fnSelector.priority;

  return function(
    this: Data,
    arg: string | string[],
    style: StyleObject,
    debug?: DebugData,
  ) {
    const callsite = resolveCallsite(debug);

    const args = Array.isArray(arg) ? arg : [arg];

    let data = this;
    let selector: string;

    for (let i = 0, len = args.length; i < len; i++) {
      selector = args[i];

      if (DEV_CONFIG.isCheckSelectorEnabled) {
        checkSelector(fnPrefix, fnName, fnSelector, selector);
      }

      selector = before + normalizeSelectorArg(selector) + after;

      data = mergeData(
        data,
        callsite,
        transformStyle(style, transform),
        debug ?? null,
        priority !== null ? [selector, priority] : selector,
        null,
      );
    }

    return createFnResult(data, fns);
  };
}

function createArgFn<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  fns: Fns,
  createFnResult: CreateFnResult<Data>,
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  transform: StyleTransform | null,
) {
  const [before, after] = fnSelector.selector.split(SELECTOR_ARG);
  const priority = fnSelector.priority;

  return function(
    this: Data,
    arg: string,
    style: StyleObject,
    debug?: DebugData,
  ) {
    const callsite = resolveCallsite(debug);

    if (DEV_CONFIG.isCheckSelectorEnabled) {
      checkSelector(fnPrefix, fnName, fnSelector, arg);
    }

    const selector = before + normalizeSelectorArg(arg) + after;

    const data = mergeData(
      this,
      callsite,
      transformStyle(style, transform),
      debug ?? null,
      priority !== null ? [selector, priority] : selector,
      null,
    );

    return createFnResult(data, fns);
  };
}

function createSimpleFn<Data extends BuilderData>(
  mergeData: MergeData<Data>,
  fns: Fns,
  createFnResult: CreateFnResult<Data>,
  fnSelector: Selector,
  transform: StyleTransform | null,
) {
  const selector = fnSelector.selector;
  const priority = fnSelector.priority;

  return function(
    this: Data,
    style: StyleObject,
    debug?: DebugData,
  ) {
    const callsite = resolveCallsite(debug);

    const data = mergeData(
      this,
      callsite,
      transformStyle(style, transform),
      debug ?? null,
      priority !== null ? [selector, priority] : selector,
      null,
    );

    return createFnResult(data, fns);
  };
}

function createScopeFn(
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  cloneScope: CloneScope,
) {
  const selector = fnSelector.selector.trim();

  fnSelector = { ...fnSelector, selector };

  if (selector.startsWith(SELECTOR_AT_RULE)) {
    return createScopeAtRuleFn(fnPrefix, fnName, fnSelector, cloneScope);
  }

  if (selector.includes(SELECTOR_ARGS)) {
    return createScopeArgsFn(fnPrefix, fnName, fnSelector, cloneScope);
  }

  if (selector.includes(SELECTOR_ARG)) {
    return createScopeArgFn(fnPrefix, fnName, fnSelector, cloneScope);
  }

  if (selector === SELECTOR_MERGE) {
    return createScopeMergeFn(cloneScope);
  }

  return createScopeSimpleFn(fnSelector, cloneScope);
}

function createScopeMergeFn(
  cloneScope: CloneScope,
) {
  return function(
    this: ScopeData,
    data: ScopeItems,
    debug?: DebugData,
  ) {
    const callsite = resolveCallsite(debug);

    return mergeScopeItems(
      this,
      callsite,
      data,
      debug ?? null,
      null,
      null,
      cloneScope,
    );
  };
}

function createScopeAtRuleFn(
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  cloneScope: CloneScope,
) {
  const isMedia = fnSelector.selector.startsWith(SELECTOR_MEDIA) ||
    fnSelector.selector.startsWith(SELECTOR_CONTAINER);
  const hasArg = fnSelector.selector.includes(SELECTOR_ARGS);

  const [before, after] = fnSelector.selector.split(SELECTOR_ARGS);

  type Params = [
    arg: string | string[],
    data: ScopeItems,
    debug?: DebugData,
  ];

  type WeightParams = [weight: number, ...Params];
  type SelfParams = [data: ScopeItems, debug?: DebugData];
  type WeightSelfParams = [weight: number, ...SelfParams];

  return function(
    this: ScopeData,
    ...params: Params | WeightParams | SelfParams | WeightSelfParams
  ) {
    let arg: Params[0];
    let data: Params[1];
    let debug: Params[2];
    let weight: number | null = null;

    if (hasArg) {
      if (isMedia && typeof params[0] === 'number') {
        weight = (params as WeightParams)[0];
        arg = (params as WeightParams)[1];
        data = (params as WeightParams)[2];
        debug = (params as WeightParams)[3];
      } else {
        arg = (params as Params)[0];
        data = (params as Params)[1];
        debug = (params as Params)[2];
      }
    } else if (isMedia && typeof params[0] === 'number') {
      weight = (params as WeightSelfParams)[0];
      arg = fnSelector.selector;
      data = (params as WeightSelfParams)[1];
      debug = (params as WeightSelfParams)[2];
    } else {
      arg = fnSelector.selector;
      data = (params as SelfParams)[0];
      debug = (params as SelfParams)[1];
    }

    const args = Array.isArray(arg) ? arg : [arg];
    const callsite = resolveCallsite(debug);

    let result = this;
    let selector: string;

    for (let i = 0, len = args.length; i < len; i++) {
      selector = args[i];

      if (hasArg && DEV_CONFIG.isCheckSelectorEnabled) {
        checkSelector(fnPrefix, fnName, fnSelector, selector);
      }

      selector = hasArg
        ? before + normalizeSelectorArg(selector) + after
        : selector;

      result = mergeScopeItems(
        result,
        callsite,
        data,
        debug ?? null,
        null,
        weight !== null ? [selector, weight] : selector,
        cloneScope,
      );
    }

    return result;
  };
}

function createScopeArgsFn(
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  cloneScope: CloneScope,
) {
  const [before, after] = fnSelector.selector.split(SELECTOR_ARGS);
  const priority = fnSelector.priority;

  return function(
    this: ScopeData,
    arg: string | string[],
    data: ScopeItems,
    debug?: DebugData,
  ) {
    const args = Array.isArray(arg) ? arg : [arg];
    const callsite = resolveCallsite(debug);

    let result = this;
    let selector: string;

    for (let i = 0, len = args.length; i < len; i++) {
      selector = args[i];

      if (DEV_CONFIG.isCheckSelectorEnabled) {
        checkSelector(fnPrefix, fnName, fnSelector, selector);
      }

      selector = before + normalizeSelectorArg(selector) + after;

      result = mergeScopeItems(
        result,
        callsite,
        data,
        debug ?? null,
        priority !== null ? [selector, priority] : selector,
        null,
        cloneScope,
      );
    }

    return result;
  };
}

function createScopeArgFn(
  fnPrefix: string,
  fnName: string,
  fnSelector: Selector,
  cloneScope: CloneScope,
) {
  const [before, after] = fnSelector.selector.split(SELECTOR_ARG);
  const priority = fnSelector.priority;

  return function(
    this: ScopeData,
    arg: string,
    data: ScopeItems,
    debug?: DebugData,
  ) {
    const callsite = resolveCallsite(debug);

    if (DEV_CONFIG.isCheckSelectorEnabled) {
      checkSelector(fnPrefix, fnName, fnSelector, arg);
    }

    const selector = before + normalizeSelectorArg(arg) + after;

    return mergeScopeItems(
      this,
      callsite,
      data,
      debug ?? null,
      priority !== null ? [selector, priority] : selector,
      null,
      cloneScope,
    );
  };
}

function createScopeSimpleFn(
  fnSelector: Selector,
  cloneScope: CloneScope,
) {
  const selector = fnSelector.selector;
  const priority = fnSelector.priority;

  return function(
    this: ScopeData,
    data: ScopeItems,
    debug?: DebugData,
  ) {
    const callsite = resolveCallsite(debug);

    return mergeScopeItems(
      this,
      callsite,
      data,
      debug ?? null,
      priority !== null ? [selector, priority] : selector,
      null,
      cloneScope,
    );
  };
}

function mergeScopeItems(
  scope: ScopeData,
  callsite: BuilderCallsite | null,
  data: ScopeItems,
  debug: DebugData | null,
  selector: ItemSelector | null,
  atRule: ItemSelector | null,
  cloneScope: CloneScope,
) {
  return mergeScopeData(cloneScope(scope, callsite), callsite, data, debug, selector, atRule);
}
