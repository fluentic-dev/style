import { combineStyle, style, type StyleMergeItems } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';
import { cx, panelOverride, panelSlot, utility } from './classname.js';
import { customStyle } from './style.js';
import { card, cardSlot, responsiveUtility, twcx } from './tailwind.js';

// Static merge preserves the target's methods, even across factories.
export const mergedUtility = responsiveUtility.merge(card, utility);
export const mixedInputs = [customStyle, utility] as const satisfies StyleMergeItems;
export const classSlot = twcx.slot('flex').md('p-18').merge(mixedInputs, card);
export const mergedSlot = cx.merge(classSlot, mixedInputs);
export const classOverride = mergedSlot('shadow-md').dark('p-18').merge(card, mixedInputs);
export const classScope = twcx.scope([classOverride]).md([cardSlot({ p: '$4' })]);
export const classScopeTarget = classScope(classSlot);
export const classSelector = twcx.selector('.label');
export const classRule = classSelector('flex').merge(mixedInputs).md('p-18');
export const classSheet = createSheet([classRule, twcx.selector('.direct', 'flex', 'p-18')]);
style.merge(classSlot, utility).md('flex');
twcx.merge(customStyle, mixedInputs).over({});

export const mergedPanel = cx.merge(panelSlot, mixedInputs, card).keyboard('ring');
export const objectResult = style().merge(utility, mixedInputs).hover({ opacity: 0.8 });
export const objectSlot = style.slot({ display: 'flex' }).merge(utility);
export const objectOverride = objectSlot({ gap: 4 }).merge(card);
export const scopedPanel = classScope.merge([objectOverride, panelOverride]);
export const panelStyles = combineStyle({ root: panelSlot, label: objectSlot }, scopedPanel(panelSlot));
