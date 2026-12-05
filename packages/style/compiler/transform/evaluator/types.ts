import type { StyleFnMeta } from '../../../style/style';

export const COMPILED_SLOT_REF = Symbol('compiled-slot-ref');

export function isCompiledSlotRef(value: unknown): value is EvalSlotRef {
  return !!value && typeof value === 'object' &&
    (value as EvalSlotRef)[COMPILED_SLOT_REF] === true;
}

export type ResolveImportFn = (
  source: string,
  from: string,
) => EvalModuleBindings | null;

export type ImportMap = Map<string, {
  source: string;
  name: string;
}>;

export type EvalModuleBindings = Map<string, EvalResult>;

export type EvalSlotRef = {
  [COMPILED_SLOT_REF]: true;
  meta?: StyleFnMeta;
  ok: false;
  reason: 'slot-ref';
  filePath: string;
  slotId: string;
};

export type EvalOk = { ok: true; value: unknown; };
export type EvalFail = { ok: false; reason: string; };
export type EvalResult = EvalOk | EvalFail | EvalSlotRef | EvalSelectorRef;

export const COMPILED_SELECTOR_REF = Symbol('compiled-selector-ref');

export type EvalSelectorRef = {
  [COMPILED_SELECTOR_REF]: true;
  meta: StyleFnMeta;
  ok: false;
  reason: 'selector-ref';
};

export function isCompiledSelectorRef(value: unknown): value is EvalSelectorRef {
  return !!value && typeof value === 'object' &&
    (value as EvalSelectorRef)[COMPILED_SELECTOR_REF] === true;
}
