import type { Selector } from '../../selector';
import type { StyleObject } from '../../style/types';
import type { Scope } from '../../style/values';
import type { DebugData, SelectorData, SelectorOverrideData, SlotData, SlotOverrideData, StyleData } from '../data';
import type { selectorOverrideRule, slotOverrideRule } from './binding';
import type {
  ScopeSelectorFns,
  ScopeSelfFn,
  SelectorOverrideSelectorFns,
  SlotOverrideSelectorFns,
  SlotSelectorFns,
  StyleSelectorFns,
} from './fns';

export type { ScopeSelfFn };

export type AtRuleStyleData<Style = unknown> = StyleObject<Style> | StyleData<Style>;
export type SelectorOverrideStyleData<Style = unknown> = StyleObject<Style> | StyleData<Style>;

export type SelectorsRecord = Record<string, Selector>;

export type SelectItemFalsy = false | null | undefined;
export type SelectItems<Item> =
  | Item
  | (Item | SelectItemFalsy)[];

export type StyleBuilderFns<Style, Selectors> =
  & StyleSelectorFns<Style, Selectors>
  & {};

export type SlotBuilderFns<Style, Selectors> =
  & SlotSelectorFns<Style, Selectors>
  & {};

export type SlotOverrideBuilderFns<Style, Selectors> =
  & SlotOverrideSelectorFns<Style, Selectors>
  & {};

export type SelectorOverrideBuilderFns<Style, Selectors> =
  & SelectorOverrideSelectorFns<Style, Selectors>
  & {};

export type ScopeFns<Selectors> =
  & ScopeSelectorFns<Selectors>
  & {};

export type StyleBuilder<Style, Selectors> =
  & StyleData<Style>
  & StyleBuilderFns<Style, Selectors>;

export type SlotBuilder<Style, Selectors> =
  & SlotData<Style>
  & ((style?: StyleObject<Style>) => ReturnType<typeof slotOverrideRule<Style, Selectors>>)
  & SlotBuilderFns<Style, Selectors>;

export type SlotOverrideBuilder<Style, Selectors> =
  & SlotOverrideData<Style>
  & SlotOverrideBuilderFns<Style, Selectors>;

export type ScopeBuilder<Selectors> =
  & Scope
  & ScopeFns<Selectors>
  & {};

export type SelectorBuilder<Style, Selectors> =
  & SelectorData<Style>
  & ((
    style?: SelectorOverrideStyleData<Style>,
    debug?: DebugData,
  ) => ReturnType<typeof selectorOverrideRule<Style, Selectors>>)
  & SelectorOverrideBuilderFns<Style, Selectors>;

export type SelectorOverrideBuilder<Style, Selectors> =
  & SelectorOverrideData<Style>
  & ((style?: SelectorOverrideStyleData<Style>) => ReturnType<typeof selectorOverrideRule<Style, Selectors>>)
  & SelectorOverrideBuilderFns<Style, Selectors>;
