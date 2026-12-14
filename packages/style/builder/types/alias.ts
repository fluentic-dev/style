import type { AtRuleRef, PlainStyleObject, StyleKeyframesObject, StyleObject, StyleWeightValue } from '../../style';
import type { StyleImportantValue } from '../../style/important';
import type { mergeStyles } from '../merge';
import type { ManualSelectorInput } from '../selector_override';
import type { selectorOverrideRule, selectorRule } from './binding';
import type { ScopeSelfFn, SlotSelfFn, StyleSelfFn } from './fns';
import type { ScopeBuilder, SelectorOverrideStyleData, SelectorsRecord } from './types';

export type StyleScopeFn<Selectors> = ScopeSelfFn<Selectors> & ScopeBuilder<Selectors>;

type StyleSelectorFn<Props, Selectors> = {
  (
    selector: ManualSelectorInput,
  ): ReturnType<typeof selectorRule<Props, Selectors>>;
  (
    selector: ManualSelectorInput,
    style: SelectorOverrideStyleData<Props>,
  ): ReturnType<typeof selectorOverrideRule<Props, Selectors>>;
};

// The public interface gives declaration emit a stable name. Keep properties in
// a separate type so their hovers omit the factory’s selector map.
export interface StyleFn<Props = any, Selectors extends SelectorsRecord = any>
  extends StyleSelfFn<Props, Selectors>, StyleMembers<Props, Selectors>
{}

type StyleMembers<Props, Selectors> = {
  slot: SlotSelfFn<Props, Selectors>;
  scope: StyleScopeFn<Selectors>;
  selector: StyleSelectorFn<Props, Selectors>;

  weight: <const T>(value: T, weight: number) => StyleWeightValue<T>;
  important: <const T>(value: T, native?: boolean) => StyleImportantValue<T>;
  raw: <T extends StyleObject<Props>>(style: T) => T;
  plain: <T extends PlainStyleObject<Props>>(style: T) => T;
  keyframes: <T extends StyleKeyframesObject<Props>>(frames: T) => AtRuleRef;
  merge: typeof mergeStyles;
};
