import { type ClassNameTransform, classNameValue, importantValue, isClassNameValue } from '../../style';
import { isStyleImportantValue } from '../../style/important';
import { isStyleWeightValue, weightValue } from '../../style/weight';
import { type DebugData, isDebugData } from '../data';
import type { StyleInputAdapter } from '../style_fns';
import type { ClassNameItem, ImportantClassName, WeightedClassName } from './types';

type StyleRecord = Record<string, unknown>;
type FlattenedClassName<ClassName extends string> = {
  className: ClassName;
  important: boolean;
  weight: number | null;
};

export function classNameInput<Utility extends string>(transform: ClassNameTransform<Utility>): StyleInputAdapter {
  return (params) => {
    const last = params[params.length - 1];
    const debug = isDebugData(last) ? last : undefined;
    if (debug) params.pop();
    const result = classNameItemsToStyle(params as ClassNameItem<Utility>[], transform, debug);
    return [result.style ?? {}, result.debug ?? undefined];
  };
}

function classNameItemsToStyle<ClassName extends string>(
  items: readonly ClassNameItem<ClassName>[],
  transform: ClassNameTransform<ClassName>,
  debug?: DebugData,
): { style: StyleRecord | null; debug: DebugData | null; } {
  let style: StyleRecord | null = null;
  let debugFields: NonNullable<DebugData['fields']> | null = null;

  for (const item of flattenClassNameItems(items)) {
    const transformed = decorateClassNameStyle(
      transform.transform(item.className) as StyleRecord,
      item.className,
    );
    const weighted: StyleRecord = item.weight === null
      ? transformed
      : applyClassNameWeight(transformed, item.weight);
    const nextStyle = item.important ? applyClassNameImportant(weighted) : weighted;

    style = style ? Object.assign({}, style, nextStyle) : nextStyle;

    const loc = debug?.classNames?.[item.className];
    if (loc) {
      const nextDebugFields: NonNullable<DebugData['fields']> = debugFields
        ? Object.assign({}, debugFields)
        : Object.assign({}, debug?.fields ?? {});
      for (const property of Object.keys(transformed)) {
        nextDebugFields[property] = loc;
      }
      debugFields = nextDebugFields;
    }
  }

  return {
    style,
    debug: debug && debugFields
      ? {
        ...debug,
        fields: debugFields,
      }
      : debug ?? null,
  };
}

function decorateClassNameStyle<ClassName extends string>(
  style: StyleRecord,
  className: ClassName,
): StyleRecord {
  const result: StyleRecord = {};

  for (const [property, value] of Object.entries(style)) {
    if (value === null || value === undefined) {
      result[property] = value;
      continue;
    }

    result[property] = decorateClassNameValue(value, className);
  }

  return result;
}

function decorateClassNameValue<ClassName extends string>(
  value: unknown,
  className: ClassName,
): unknown {
  if (isClassNameValue(value)) return value;

  if (isStyleImportantValue(value)) {
    return importantValue(decorateClassNameValue(value.value, className), value.native);
  }

  if (isStyleWeightValue(value)) {
    return weightValue(decorateClassNameValue(value.value, className), value.weight);
  }

  return classNameValue(value, className);
}

function flattenClassNameItems<ClassName extends string>(
  items: readonly ClassNameItem<ClassName>[],
): FlattenedClassName<ClassName>[] {
  const result: FlattenedClassName<ClassName>[] = [];

  for (const item of items) {
    collectClassNameItem(item, result);
  }

  return result;
}

function collectClassNameItem<ClassName extends string>(
  item: ClassNameItem<ClassName>,
  result: FlattenedClassName<ClassName>[],
) {
  if (!item) return;

  if (typeof item === 'string') {
    result.push({ className: item, important: false, weight: null });
    return;
  }

  if (Array.isArray(item)) {
    for (const child of item) collectClassNameItem(child, result);
    return;
  }

  if (isWeightedClassName(item)) {
    result.push({ ...item, important: false });
    return;
  }

  if (isImportantClassName(item)) {
    result.push({ className: item.className, important: true, weight: null });
  }
}

function isWeightedClassName<ClassName extends string>(
  item: unknown,
): item is WeightedClassName<ClassName> {
  if (!item || typeof item !== 'object') return false;

  const weighted = item as Partial<WeightedClassName<ClassName>>;
  return typeof weighted.className === 'string' && typeof weighted.weight === 'number';
}

function isImportantClassName<ClassName extends string>(
  item: unknown,
): item is ImportantClassName<ClassName> {
  if (!item || typeof item !== 'object') return false;

  const important = item as Partial<ImportantClassName<ClassName>>;
  return typeof important.className === 'string' && important.important === true;
}

function applyClassNameWeight(
  style: StyleRecord,
  weight: number,
): StyleRecord {
  const weighted: StyleRecord = {};

  for (const [property, value] of Object.entries(style)) {
    if (value === null || value === undefined) {
      weighted[property] = value;
      continue;
    }

    weighted[property] = weightValue(value, weight);
  }

  return weighted;
}

function applyClassNameImportant(style: StyleRecord): StyleRecord {
  const important: StyleRecord = {};

  for (const [property, value] of Object.entries(style)) {
    if (value === null || value === undefined) {
      important[property] = value;
      continue;
    }

    important[property] = importantValue(value);
  }

  return important;
}
