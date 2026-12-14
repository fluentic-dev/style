import { classNameTransform, createClassNameFn } from '@fluentic/style';
import { createSelectorAssert, PrioritySelectors, selector } from '@fluentic/style/selector';

// A minimal factory with static merge and no merge selector.
export const { className: cx } = createClassNameFn({
  selectors: { over: PrioritySelectors.hover },
  transform: classNameTransform<'bold' | 'light'>({
    transform: (name) => ({ fontWeight: name === 'bold' ? 700 : 300 }),
  }),
});
export const customClassFactory = cx;
export const utility = cx('light');
export const chainedUtility = utility.over(cx.weight('bold', 2));

// Compare completions inside a utility string and the first argument of state().
export const state = selector(
  '[data-state="$"]',
  createSelectorAssert<'open' | 'closed'>((value) => {
    if (value !== 'open' && value !== 'closed') throw new Error('Unknown panel state');
  }),
);
export const { className: panel } = createClassNameFn({
  selectors: { state, keyboard: PrioritySelectors.focusVisible, merge: PrioritySelectors.merge },
  transform: classNameTransform<'row' | 'compact' | 'ring'>({
    transform: (name) =>
      ({ row: { display: 'flex' }, compact: { gap: 4 }, ring: { outline: '2px solid' } } as const)[name],
  }),
});
export const panelSlot = panel.slot('row', [false, null, ['compact']]).state('open', 'ring');
export const panelOverride = panelSlot('compact').keyboard(panel.important('ring'));
