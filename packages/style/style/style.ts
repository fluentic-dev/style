import {
  createScopeBuilder,
  createSelectorBuilder,
  createSlotBuilder,
  createStyleBuilder,
  type SelectorsRecord,
} from '../builder';
import type { ClassNameFn } from '../builder/classname';
import { mergeStyles } from '../builder/merge';
import type { StyleFn } from '../builder/types/alias';
import type { styleFnRule } from '../builder/types/binding';
import type { StableIdInput } from '../css/utils';
import { PrioritySelectors } from '../selector/presets';
import { symbol } from '../utils/symbol';
import { type } from '../utils/type';
import type { Type } from '../utils/type';
import { importantValue } from './important';
import { createStyleKeyframes } from './keyframes';
import type { ClassNameTransform, StyleTransform } from './transform';
import type { CSSProperties } from './types';
import { weightValue } from './weight';

const META: unique symbol = symbol('style.fn:meta');

export type StyleFnMeta =
  | {
    mode: 'StyleObject';
    selectors: SelectorsRecord;
    transform: StyleTransform | null;
  }
  | {
    mode: 'ClassName';
    selectors: SelectorsRecord;
    transform: ClassNameTransform;
  };

export type { StyleFn } from '../builder/types/alias';

type BoundStyleFn<Props, Selectors extends SelectorsRecord> = ReturnType<typeof styleFnRule<StyleFn<Props, Selectors>>>;

export const style: BoundStyleFn<CSSProperties, typeof PrioritySelectors> = createStyleFn({
  style: type<CSSProperties>,
  selectors: PrioritySelectors,
}).style;

export function createStyleFn<
  Style = CSSProperties,
  const Selectors extends SelectorsRecord = typeof PrioritySelectors,
>(args: {
  style?: Type<Style>;
  selectors: Selectors;
  transform?: StyleTransform<Style> | null;
}): { style: BoundStyleFn<Style, Selectors>; } {
  const { selectors, transform = null } = args;

  type Fn = StyleFn<Style, Selectors>;

  const fnStyle = createStyleBuilder<Style, Selectors>(selectors, transform);
  const fnSlot = createSlotBuilder<Style, Selectors>(selectors, transform);
  const fnScope = createScopeBuilder<Selectors>(selectors);
  const fnSelector = createSelectorBuilder<Style, Selectors>(selectors, transform);

  const fnWeight: Fn['weight'] = (value, weight) => {
    return weightValue(value, weight);
  };

  const fnImportant: Fn['important'] = (value, native) => {
    return importantValue(value, native);
  };

  const fnRaw: Fn['raw'] = (style) => style;

  const fnPlain: Fn['plain'] = (style) => style;

  const fnKeyframes: Fn['keyframes'] = (frames, stableId?: StableIdInput) => {
    return createStyleKeyframes(frames, transform ?? null, stableId);
  };

  const style = fnStyle as unknown as Fn;

  style.slot = fnSlot;
  style.scope = fnScope;
  style.weight = fnWeight;
  style.important = fnImportant;
  style.raw = fnRaw;
  style.plain = fnPlain;
  style.keyframes = fnKeyframes;
  style.merge = mergeStyles;
  style.selector = fnSelector;

  const meta: StyleFnMeta = {
    mode: 'StyleObject',
    selectors,
    transform: transform ?? null,
  };

  assignStyleFnMeta(style, meta);

  return { style };
}

export type StyleFnWithMeta = StyleFn | ClassNameFn<any, any>;

export function assignStyleFnMeta<T extends object>(
  styleFn: T,
  meta: StyleFnMeta,
) {
  Object.assign(styleFn, { [META]: meta });
  return styleFn;
}

export function getStyleFnMeta(styleFn: StyleFnWithMeta) {
  return (styleFn as any)[META] as StyleFnMeta;
}
