import type {
  ClassNameStyle,
  Scope,
  ScopeTarget,
  SelectorOverride,
  Sheet,
  Slot,
  SlotOverride,
  Style,
  StyleProp,
  StyleSelector,
  StyleTheme,
} from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';
import { utility } from './classname.js';
import { css, custom, customStyle, selector } from './style.js';
import { card, cardSlot, inferredCard, responsiveUtility } from './tailwind.js';

// A consumer can mix factories without naming a selector map.
export const classes: ClassNameStyle = responsiveUtility;
export const values: Style[] = [css, customStyle, card, inferredCard, utility, classes];
export const valueSlot: Slot = cardSlot;
export const valueOverride: SlotOverride = valueSlot({ p: '$4' });
export const valueScope: Scope = custom.scope([valueOverride]);
export const valueTarget = valueScope(valueSlot) satisfies ScopeTarget;
export const valueSelector: StyleSelector = selector;
export const valueRule: SelectorOverride = valueSelector(css);
export const valueSheet: Sheet = createSheet([valueRule]);
export const valueTheme: StyleTheme = [valueScope, valueSheet];
export const valueProp: StyleProp = [values, valueSlot, valueSheet];
export const exact = { css, customStyle } satisfies Record<string, Style>;
exact.customStyle.over({});

// Compare completion on checkedSlot and the explicitly annotated valueSlot.
export const checkedSlot = cardSlot satisfies Slot;
export function withBaseStyle(input: Style): StyleProp {
  return [css, input];
}
export const combined = withBaseStyle(classes);
