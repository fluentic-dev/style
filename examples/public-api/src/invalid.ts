// Type-check only. Each directive fails if the invalid call becomes legal.
import { type Style, style } from '@fluentic/style';
import { cx, panelSlot, utility } from './classname.js';
import { classScope, classSelector, classSlot, mergedSlot } from './composition.js';
import { compact, customSlot } from './style.js';
import { card, responsiveUtility, tw, twcx, twExtended } from './tailwind.js';
import { valueSheet, valueSlot } from './values.js';

// @ts-expect-error Only configured selector names are available.
customSlot.hover({});
// @ts-expect-error A custom factory must not add methods to the default style.
style().over({});
// @ts-expect-error A compact theme name must not widen the spacing scale.
twExtended({ p: '$missing' });
// @ts-expect-error Native CSS properties require the extended transform.
tw({ fontVariantNumeric: 'tabular-nums' });
// @ts-expect-error Static merging keeps the target's utility vocabulary.
mergedSlot('not-a-utility');
// @ts-expect-error Only built styles are valid merge inputs.
classSlot.merge('flex');
// @ts-expect-error A slot can be a target but cannot be a style input.
twcx.merge(card, classSlot);
// @ts-expect-error Compact parameter names must preserve the factory's utility set.
cx('p-18');
// @ts-expect-error Nested arrays also use the configured theme.
twcx(['flex', ['p-missing']]);
// @ts-expect-error Class names stay specific to each transform.
utility.over('p-18');
// @ts-expect-error An unrelated factory cannot add selectors to this chain.
responsiveUtility.over('flex');
// @ts-expect-error Slot values do not promise a particular factory's selectors.
valueSlot.dark({});
// @ts-expect-error A single style value cannot be a sheet.
export const wrongKind: Style = valueSheet;

// @ts-expect-error Only the configured panel states are valid.
panelSlot.state('hidden', 'ring');
// @ts-expect-error Built styles require a merge selector for chained merging.
utility.merge(card);
// @ts-expect-error Scope merge expects overrides.
classScope.merge(card);
// @ts-expect-error Manual selectors use the same utility vocabulary.
classSelector('missing-utility');
// @ts-expect-error Build the object style before merging.
style.merge(card, { padding: 4 });
// @ts-expect-error The transform requires a boolean.
compact({ dense: 'yes' });
