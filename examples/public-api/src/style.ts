import { createStyleFn, type CSSProperties, style, styleTransform, type } from '@fluentic/style';
import { PrioritySelectors } from '@fluentic/style/selector';

// Hover the results before and after chaining. Their names stay compact.
export const css = style({ color: 'red', padding: 4 });
export const hoveredStyle = css.hover({});
export const slot = style.slot({});
export const hoveredSlot = slot.hover({});
export const override = slot({});
export const hoveredOverride = override.hover({});
export const scope = style.scope([override]);
export const hoveredScope = scope.hover([override]);
export const directScope = style.scope.hover([override]);
export const inferredTarget = scope(slot);
export const selector = style.selector('&');
export const selectorOverride = style.selector('&', {});
export const curriedOverride = selector({});
export const hoveredSelector = selector.hover({});
export const hoveredSelectorOverride = selectorOverride.hover({});
export const repeatedOverride = selectorOverride({});

// Compare a full preset, an extended map and a factory with just one selector.
export const { style: preset } = createStyleFn({ style: type<CSSProperties>, selectors: PrioritySelectors });
export const rules = { link: preset({}).hover({}).focusVisible({}) };
export const presetStyle = rules.link;
export const presetSlot = preset.slot().hover({});
export const presetOverride = presetSlot({}).hover({});
export const presetScope = preset.scope([presetOverride]).hover([]);
export const presetSelector = preset.selector('&');
export const presetSelectorOverride = presetSelector({}).hover({});
export const extendedSelectors = { ...PrioritySelectors, over: PrioritySelectors.hover };
export const { style: extended } = createStyleFn({ selectors: extendedSelectors });
export const extendedStyle = extended().hover({}).over({});
export const extendedSlot = extended.slot().over({}).hover({});
export const extendedScope = extended.scope().over([]);
export const extendedSelector = extended.selector('&', {}).over({});
export const { style: custom } = createStyleFn({ selectors: { over: PrioritySelectors.hover } });
export const customSlot = custom.slot().over({});
export const customStyle = custom().over({});
export const customScope = custom.scope([customSlot({}).over({})]).over([]);
export const customSelector = custom.selector('&', {}).over({});
export const presetFactory = style;
export const customFactory = custom;

// Property completion follows the transform. Try compact({ ... }).
export const { style: compact } = createStyleFn({
  selectors: PrioritySelectors,
  transform: styleTransform<{ dense: boolean; }>({ transform: ({ dense }) => ({ padding: dense ? 4 : 12 }) }),
});
export const denseButton = compact({ dense: true }).hover({ dense: false });
export const fade = style.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
export const padding = style.plain({ padding: 4 });
export const animated = style.raw({
  ...padding,
  animationName: fade,
  opacity: style.important(1),
  color: style.weight('navy', 2),
});
