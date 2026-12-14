import { createClassNameFn, createStyleFn, type } from '@fluentic/style';
import {
  createDefaultedTailwindStyleConfig,
  createTailwindClassNamePreset,
  createTailwindExtendedStyleTransform,
  createTailwindStyleTransform,
  defaultTailwindStyleConfig,
  type TailwindExtendedStyle,
  TailwindSelectors,
} from '@fluentic/style/presets/tailwind';

// Compare default theme completion with the added accent color and spacing 18.
export const defaults = defaultTailwindStyleConfig;
export const themeConfig = createDefaultedTailwindStyleConfig({
  theme: { spacing: { 18: '4.5rem' }, colors: { accent: '#078' } },
});
export const twTransform = createTailwindStyleTransform(themeConfig);
export const extendedTransform = createTailwindExtendedStyleTransform(themeConfig);
export const { style: tw } = createStyleFn({
  selectors: TailwindSelectors,
  transform: twTransform,
});
export const { style: twExtended } = createStyleFn({
  selectors: TailwindSelectors,
  transform: extendedTransform,
});
export const card = tw({ bg: '$accent' }).md({ p: '$18' });
export const inferredCard = twExtended({ bg: '$accent', fontVariantNumeric: 'tabular-nums' }).md({ p: '$18' });
export const cardSlot = twExtended.slot({ p: '$4' }).dark({ bg: '$accent' });
export const { className: twcx } = createClassNameFn(createTailwindClassNamePreset(themeConfig));
export const objectFactory = twExtended;
export const classFactory = twcx;
export const responsiveUtility = twcx('flex').md('p-18').dark('shadow-md');

export const { style: explicit } = createStyleFn({
  style: type<TailwindExtendedStyle<typeof themeConfig.theme>>,
  selectors: TailwindSelectors,
  transform: extendedTransform,
});
export const explicitCard = explicit({ bg: '$accent', p: '$18' });
export const { className: base } = createClassNameFn(createTailwindClassNamePreset(defaults));
export const basicCard = base('flex', 'p-4');
