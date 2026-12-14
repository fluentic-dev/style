import type { StyleMergeItems } from '../../style/values';
import type { ManualSelectorInput } from '../selector_override';
import type {
  classNameItemsRule,
  classNameRule,
  classSelectorOverrideRule,
  classSelectorRule,
  classSlotOverrideRule,
  classSlotRule,
} from '../types/binding';
import type { GetSelectorFn, SelectorArg, SelectorString } from '../types/fns';

type ClassNameItems<ClassName extends string> = ReturnType<typeof classNameItemsRule<ClassName>>;

type ClassNameFn<ClassName extends string, Self> = {
  (...items: ClassNameItems<ClassName>): Self;
};

type ClassNameArgFn<ClassName extends string, Self, Arg extends string> = {
  (selector: Arg, ...items: ClassNameItems<ClassName>): Self;
};

type ClassNameArgsFn<ClassName extends string, Self, Arg extends string> = {
  (selector: Arg | readonly Arg[], ...items: ClassNameItems<ClassName>): Self;
};

type ClassNameMergeFn<Self> = {
  (...styles: StyleMergeItems): Self;
};

type ClassNameAtRuleFn<ClassName extends string, Self, Arg> = {
  (selector: Arg, ...items: ClassNameItems<ClassName>): Self;
};

type ClassNameAtRuleNoArgFn<ClassName extends string, Self> = {
  (...items: ClassNameItems<ClassName>): Self;
};

type ClassNameMediaFn<ClassName extends string, Self, Arg> = ClassNameAtRuleFn<ClassName, Self, Arg> & {
  (weight: number, selector: Arg, ...items: ClassNameItems<ClassName>): Self;
};

type ClassNameMediaNoArgFn<ClassName extends string, Self> = ClassNameAtRuleNoArgFn<ClassName, Self> & {
  (weight: number, ...items: ClassNameItems<ClassName>): Self;
};

type ClassNameAtRuleArgFn<ClassName extends string, Self, Arg extends string> = ClassNameAtRuleFn<ClassName, Self, Arg>;
type ClassNameAtRuleArgsFn<ClassName extends string, Self, Arg extends string> = ClassNameAtRuleFn<
  ClassName,
  Self,
  Arg | readonly Arg[]
>;

type ClassNameMediaArgFn<ClassName extends string, Self, Arg extends string> = ClassNameMediaFn<ClassName, Self, Arg>;
type ClassNameMediaArgsFn<ClassName extends string, Self, Arg extends string> = ClassNameMediaFn<
  ClassName,
  Self,
  Arg | readonly Arg[]
>;

type GetClassNameFn<Selector, ClassName extends string, Self> = SelectorString<Selector> extends '...'
  ? ClassNameMergeFn<Self>
  : GetSelectorFn<SelectorString<Selector>, {
    MediaNoArg: ClassNameMediaNoArgFn<ClassName, Self>;
    MediaArgs: ClassNameMediaArgsFn<ClassName, Self, SelectorArg<Selector>>;
    MediaArg: ClassNameMediaArgFn<ClassName, Self, SelectorArg<Selector>>;
    AtRuleNoArg: ClassNameAtRuleNoArgFn<ClassName, Self>;
    AtRuleArgs: ClassNameAtRuleArgsFn<ClassName, Self, SelectorArg<Selector>>;
    AtRuleArg: ClassNameAtRuleArgFn<ClassName, Self, SelectorArg<Selector>>;
    Args: ClassNameArgsFn<ClassName, Self, SelectorArg<Selector>>;
    Arg: ClassNameArgFn<ClassName, Self, SelectorArg<Selector>>;
    Default: ClassNameFn<ClassName, Self>;
  }>;

export type ClassNameSelfFn<ClassName extends string, Selectors> = (
  ...items: ClassNameItems<ClassName>
) => ReturnType<typeof classNameRule<ClassName, Selectors>>;

export type ClassNameSlotFn<C extends string, S> = (
  ...items: ClassNameItems<C>
) => ReturnType<typeof classSlotRule<C, S>>;
export type ClassNameSlotCall<C extends string, S> = (
  ...items: ClassNameItems<C>
) => ReturnType<typeof classSlotOverrideRule<C, S>>;
export type ClassNameSelectorFn<C extends string, S> = {
  (selector: ManualSelectorInput): ReturnType<typeof classSelectorRule<C, S>>;
  (selector: ManualSelectorInput, ...items: ClassNameItems<C>): ReturnType<typeof classSelectorOverrideRule<C, S>>;
};
export type ClassNameSelectorCall<C extends string, S> = (
  ...items: ClassNameItems<C>
) => ReturnType<typeof classSelectorOverrideRule<C, S>>;

export type ClassNameSelectorFns<
  ClassName extends string,
  Selectors,
  Kind extends 'style' | 'slot' | 'override' | 'selector' = 'style',
> = {
  [P in keyof Selectors]: GetClassNameFn<
    Selectors[P],
    ClassName,
    Kind extends 'slot' ? ReturnType<typeof classSlotRule<ClassName, Selectors>>
      : Kind extends 'override' ? ReturnType<typeof classSlotOverrideRule<ClassName, Selectors>>
      : Kind extends 'selector' ? ReturnType<typeof classSelectorOverrideRule<ClassName, Selectors>>
      : ReturnType<typeof classNameRule<ClassName, Selectors>>
  >;
};
