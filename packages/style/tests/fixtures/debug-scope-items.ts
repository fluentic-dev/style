import { createToken, createValues, style } from '@fluentic/style';

type Slot = ReturnType<typeof style.slot>;

export const buttonBaseStyles: { container: Slot; label: Slot; } = {
  container: style.slot({ color: 'black' }),
  label: style.slot({ color: 'black' }),
};
export const pageStyles: { panel: Slot; title: Slot; } = {
  panel: style.slot({ padding: 4 }),
  title: style.slot({ fontSize: 16 }),
};
export const themeColor = createToken('black');

export const standaloneSlot: Slot = style.slot({ color: 'black' });
export const selectorTarget: unknown = style.selector('.external');
export const tones = createValues(['red', 'blue']);
