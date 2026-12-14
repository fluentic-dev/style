import { createSheet } from '../css';
import {
  type ClassNameStyle,
  classNameTransform,
  combineStyle,
  createClassNameFn,
  createStyleFn,
  type Scope,
  type ScopeTarget,
  type SelectorOverride,
  type Sheet,
  type Slot,
  type SlotOverride,
  type Style,
  style,
  type StyleProp,
  type StyleSelector,
  type StyleTheme,
  type,
} from '../index';
import { PrioritySelectors } from '../selector';

type BadgeProps = { tone: 'quiet' | 'strong'; };

const { style: badge } = createStyleFn({
  style: type<BadgeProps>,
  selectors: { over: PrioritySelectors.hover },
});

const { className: cx } = createClassNameFn({
  selectors: { over: PrioritySelectors.hover },
  transform: classNameTransform<'bold'>({ transform: () => ({ fontWeight: 'bold' }) }),
});

const root: Style = style({ color: 'red' });
const label: Style = badge({ tone: 'quiet' });
const utility: ClassNameStyle = cx('bold').over('bold');
const styles: Style[] = [root, label, utility];

const badgeSlot = badge.slot();
const slot: Slot = badgeSlot;
const override: SlotOverride = slot({ tone: 'strong' });
const slots: Slot[] = [style.slot(), slot];
const overrides: SlotOverride[] = [override, style.slot()({ color: 'red' })];
const scope: Scope = badge.scope(overrides);
const target: ScopeTarget = scope(slot);
const scoped: StyleProp = combineStyle(slot, target);

const badgeSelector = badge.selector('&');
const selector: StyleSelector = badgeSelector;
const selected: SelectorOverride = selector(label);
const selectors: StyleSelector[] = [selector, style.selector('&')];
const rules: SelectorOverride[] = [selected({ tone: 'quiet' }), style.selector('&', {})];
const sheet: Sheet = createSheet([...selectors, ...rules]);
const theme: StyleTheme = [scope, sheet, false];
const css: StyleProp = [styles, slots, sheet, scoped, null];

const named = { base: style(), custom: badge() } satisfies Record<string, Style>;

named.base.hover({});
named.custom.over({ tone: 'quiet' });

// @ts-expect-error An annotation does not promise a specific selector.
root.hover({});
// @ts-expect-error Broad styles have no selector methods.
label.over({});
// @ts-expect-error Inferred slots retain their property schema.
badgeSlot({ tone: 'unknown' });
// @ts-expect-error Selector overrides preserve the property schema.
badgeSelector(label)({ tone: 'unknown' });
// @ts-expect-error A value is not a plain object of CSS properties.
const _plain: Style = { color: 'red' };
// @ts-expect-error Slots have a distinct value kind.
const _wrong: Style = slot;
// @ts-expect-error A scope belongs in a theme.
const _wrongScope: Style = scope;
// @ts-expect-error Slot overrides belong in a scope.
const _wrongOverride: Style = override;
// @ts-expect-error Selector overrides belong in a sheet.
const _wrongSelector: Style = selected;
// @ts-expect-error Identical display names do not make different factories interchangeable.
const _incompatible: typeof named.custom = named.base;
// @ts-expect-error Inferred builders with identical selectors still check the schema.
const _wrongSchema: typeof named.custom = createStyleFn({ selectors: { over: PrioritySelectors.hover } }).style();
// @ts-expect-error Public value annotations take no type parameters.
type _GenericStyle = Style<BadgeProps>;
// @ts-expect-error A scope target is not a theme.
const _invalidTheme: StyleTheme = target;

export { css, theme };

const utilitySlot = cx.slot('bold').over('bold');
const utilityOverride: SlotOverride = utilitySlot('bold').over(cx.weight('bold', 1));
cx.scope([utilityOverride]).over([override])(slot);
const utilityTarget = cx.selector('.label');
const utilityRule = utilityTarget('bold').over('bold');
createSheet([utilityRule, cx.selector('.direct', 'bold', 'bold')]);
const parts = [label, utility] as const;
cx.merge(badgeSlot, parts, root)({ tone: 'quiet' }).over({ tone: 'strong' });
style.merge(utilitySlot, parts, named.base)('bold').over('bold');
style.merge(cx('bold'), root).over('bold');
cx.merge(named.base, utility).hover({ color: 'red' });
style().merge(parts, utility).hover({ color: 'blue' });
// @ts-expect-error Slots cannot be merged into ordinary styles.
cx.merge(root, utilitySlot);
// @ts-expect-error Only built style values are merge inputs.
style().merge({ color: 'red' });
// @ts-expect-error Class strings must be transformed first.
style.merge(utility, 'bold');
// @ts-expect-error Selectors remain opt-in even when static merge is available.
utilitySlot.merge(root);
// @ts-expect-error Calling a merged slot preserves its vocabulary.
style.merge(utilitySlot, parts)('invalid');
// @ts-expect-error Object slots preserve their original property schema.
cx.merge(badgeSlot, utility)({ tone: 'invalid' });
// @ts-expect-error Class-name selectors accept only their own utilities.
utilityTarget('invalid');
// @ts-expect-error A slot override is a scope item.
style().merge(utilityOverride);
// @ts-expect-error Scope merge takes scope items, not style chains.
style.scope().merge(utility);
const publicSlot: Slot = utilitySlot;
const publicRule: SelectorOverride = utilityRule;
const publicTarget: StyleSelector = utilityTarget;
export { publicRule, publicSlot, publicTarget };
