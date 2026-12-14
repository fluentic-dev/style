import type { StyleData } from '../data';
import type { mergeStyles } from '../merge';
import type { StyleScopeFn } from '../types/alias';
import type { ClassNameSelectorFn, ClassNameSelectorFns, ClassNameSelfFn, ClassNameSlotFn } from './fns';

export type WeightedClassName<ClassName extends string = string> = {
  readonly className: ClassName;
  readonly weight: number;
};

export type ImportantClassName<ClassName extends string = string> = {
  readonly className: ClassName;
  readonly important: true;
};

export type ClassNameItem<ClassName extends string = string> =
  | ClassName
  | false
  | null
  | undefined
  | WeightedClassName<ClassName>
  | ImportantClassName<ClassName>
  | readonly ClassNameItem<ClassName>[];

export type ClassNameBuilderFns<ClassName extends string, Selectors> =
  & ClassNameSelectorFns<ClassName, Selectors>
  & {};

export type ClassNameBuilder<ClassName extends string, Selectors> =
  & StyleData
  & ClassNameBuilderFns<ClassName, Selectors>;

export interface ClassNameFn<ClassName extends string, Selectors>
  extends ClassNameSelfFn<ClassName, Selectors>, ClassNameMembers<ClassName, Selectors>
{}

type ClassNameMembers<ClassName extends string, Selectors> = {
  slot: ClassNameSlotFn<ClassName, Selectors>;
  scope: StyleScopeFn<Selectors>;
  selector: ClassNameSelectorFn<ClassName, Selectors>;
  merge: typeof mergeStyles;
  weight(className: ClassName, weight: number): WeightedClassName<ClassName>;
  important(className: ClassName): ImportantClassName<ClassName>;
};
