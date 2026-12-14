import type {
  ScopeData,
  ScopeTargetData,
  SelectorData,
  SelectorOverrideData,
  SheetData,
  SlotData,
  SlotOverrideData,
  StyleData,
} from '../builder/data';

/** One style from any factory. Use StyleProp for arrays and conditional inputs. */
export interface Style extends StyleData<any> {}

/** Class-name chains produce ordinary style values. */
export interface ClassNameStyle extends Style {}

export type StyleMergeItem = Style | readonly Style[];
export type StyleMergeItems = readonly StyleMergeItem[];

/** A slot with its override call signature and no factory-specific selectors. */
export interface Slot extends SlotData<any> {
  (...items: any[]): SlotOverride;
}

export interface SlotOverride extends SlotOverrideData<any> {}

/** A scope can target a slot from any factory. */
export interface Scope extends ScopeData {
  (slot: SlotData<any>): ScopeTarget;
}

export interface ScopeTarget extends ScopeTargetData {}

export interface StyleSelector extends SelectorData<any> {
  (...items: any[]): SelectorOverride;
}

export interface SelectorOverride extends SelectorOverrideData<any> {
  (...items: any[]): SelectorOverride;
}

export interface Sheet extends SheetData<any> {}
