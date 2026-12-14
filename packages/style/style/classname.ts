import {
  type ClassNameFn,
  classNameInput,
  type ImportantClassName,
  type WeightedClassName,
} from '../builder/classname';
import { mergeStyles } from '../builder/merge';
import {
  createScopeBuilder,
  createSelectorBuilder,
  createSlotBuilder,
  createStyleBuilder,
} from '../builder/style_builder';
import type { SelectorsRecord } from '../builder/types';
import type { classNameFnRule } from '../builder/types/binding';
import { PrioritySelectors } from '../selector/presets';
import type { Type } from '../utils/type';
import { assignStyleFnMeta } from './style';
import type { ClassNameTransform } from './transform';

export type { ClassNameBuilder, ClassNameFn, ClassNameItem, WeightedClassName } from '../builder/classname';
export type { ClassNameTransform } from './transform';

type InferClassName<Transform> = Transform extends ClassNameTransform<infer ClassName> ? ClassName : never;

export function createClassNameFn<
  const Selectors extends SelectorsRecord = typeof PrioritySelectors,
  const Transform extends ClassNameTransform<any> = ClassNameTransform<string>,
  ClassName extends string = InferClassName<Transform>,
>(args: {
  className?: Type<ClassName>;
  selectors: Selectors;
  transform: Transform;
}): { className: ReturnType<typeof classNameFnRule<ClassNameFn<ClassName, Selectors>>>; } {
  const { selectors, transform } = args;

  const adapt = classNameInput<ClassName>(transform);
  type Fn = ClassNameFn<ClassName, Selectors>;
  const className = createStyleBuilder(selectors, null, adapt) as unknown as Fn;
  className.slot = createSlotBuilder(selectors, null, adapt) as unknown as Fn['slot'];
  className.scope = createScopeBuilder(selectors);
  className.selector = createSelectorBuilder(selectors, null, adapt) as unknown as Fn['selector'];
  className.merge = mergeStyles;

  className.weight = (className, weight): WeightedClassName<ClassName> => {
    return { className, weight };
  };

  className.important = (className): ImportantClassName<ClassName> => {
    return { className, important: true };
  };

  assignStyleFnMeta(className, {
    mode: 'ClassName',
    selectors,
    transform,
  });

  return { className };
}
