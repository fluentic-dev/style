// Type-only entry for the editor. Declaration emit would inline these local aliases
// and display every selector on every call. No runtime module imports this file.
import type { Collapse } from '../../utils/type';
import type { ClassNameSelectorCall, ClassNameSelectorFns, ClassNameSlotCall } from '../classname/fns';
import type { ClassNameBuilder, ClassNameItem } from '../classname/types';
import type {
  BUILDER_SELECTOR,
  BUILDER_SHEET_OPTIONS,
  BUILDER_SLOT_ID,
  SelectorData,
  SelectorOverrideData,
  SheetData,
  SlotData,
  SlotOverrideData,
} from '../data';
import type {
  ScopeBuilder,
  SelectorBuilder,
  SelectorOverrideBuilder,
  SlotBuilder,
  SlotOverrideBuilder,
  StyleBuilder,
} from './types';

// Declaration emit needs names for the symbol keys on callable builders.
export type { BUILDER_SELECTOR, BUILDER_SHEET_OPTIONS, BUILDER_SLOT_ID };

// A keyless intersection keeps the local hover name. Using the built-in Record
// lets consumers emit declarations without importing a private marker type.
export function styleFnRule<Fn>() {
  type StyleFn = Fn & Record<never, never>;
  return {} as StyleFn;
}

export function classNameFnRule<Fn>() {
  type ClassNameFn = Fn & Record<never, never>;
  return {} as ClassNameFn;
}

export function styleRule<Props, Selectors>() {
  type Style = StyleBuilder<Props, Selectors> & Collapse;
  return {} as Style;
}

export function slotRule<Props, Selectors>() {
  type Slot = SlotBuilder<Props, Selectors> & Collapse;
  return {} as Slot;
}

export function slotOverrideRule<Props, Selectors>() {
  type SlotOverride = SlotOverrideBuilder<Props, Selectors> & Collapse;
  return {} as SlotOverride;
}

export function selectorRule<Props, Selectors>() {
  type StyleSelector = SelectorBuilder<Props, Selectors> & Collapse;
  return {} as StyleSelector;
}

export function selectorOverrideRule<Props, Selectors>() {
  type SelectorOverride = SelectorOverrideBuilder<Props, Selectors> & Collapse;
  return {} as SelectorOverride;
}

export function sheetRule<Props>() {
  type Sheet = SheetData<Props> & Collapse;
  return {} as Sheet;
}

export function scopeRule<Selectors>() {
  type Scope = ScopeBuilder<Selectors> & Collapse;
  return {} as Scope;
}

export function classNameItemsRule<Utility extends string>() {
  type ClassNameItems = readonly ClassNameItem<Utility>[];
  return [] as ClassNameItems;
}

export function classSlotRule<C extends string, S>() {
  type Slot = SlotData & ClassNameSlotCall<C, S> & ClassNameSelectorFns<C, S, 'slot'> & Collapse;
  return {} as Slot;
}

export function classSlotOverrideRule<C extends string, S>() {
  type SlotOverride = SlotOverrideData & ClassNameSelectorFns<C, S, 'override'> & Collapse;
  return {} as SlotOverride;
}

export function classSelectorRule<C extends string, S>() {
  type StyleSelector = SelectorData & ClassNameSelectorCall<C, S> & ClassNameSelectorFns<C, S, 'selector'> & Collapse;
  return {} as StyleSelector;
}

export function classSelectorOverrideRule<C extends string, S>() {
  type SelectorOverride =
    & SelectorOverrideData
    & ClassNameSelectorCall<C, S>
    & ClassNameSelectorFns<C, S, 'selector'>
    & Collapse;
  return {} as SelectorOverride;
}

export function classNameRule<Utility extends string, Selectors>() {
  type ClassNameStyle = ClassNameBuilder<Utility, Selectors> & Collapse;
  return {} as ClassNameStyle;
}

// Keep the theme available for completion without listing its scales on every hover.
export function tailwindConfigRule<Config>() {
  type TailwindStyleConfig = { [K in keyof Config]: Config[K]; };
  return {} as TailwindStyleConfig;
}

export function tailwindStyleRule<Props>() {
  type TailwindStyle = { [K in keyof Props]: Props[K]; };
  return {} as TailwindStyle;
}

export function tailwindExtendedStyleRule<Props>() {
  type TailwindExtendedStyle = { [K in keyof Props]: Props[K]; };
  return {} as TailwindExtendedStyle;
}
