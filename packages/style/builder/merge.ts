import type { StyleMergeItems } from '../style/values';
import { isFunction } from '../utils/object';
import { isStyleData } from './data';
import { mergeStyleData } from './style_data';
import { BUILDER_MERGE, createDefaultFnResult } from './style_fns';

export function mergeStyles<Target>(target: Target, ...styles: StyleMergeItems): Target {
  let result: unknown = target;
  for (const style of styles) {
    for (const item of Array.isArray(style) ? style : [style]) {
      result = mergeStyleResult(result, item);
    }
  }
  return result as Target;
}

function mergeStyleResult(
  target: unknown,
  style: unknown,
) {
  if (isStyleData(target)) {
    return createDefaultFnResult(
      mergeStyleData(
        target,
        null,
        isStyleData(style) ? style : null,
        null,
        null,
        null,
      ),
      Object.getPrototypeOf(target),
    );
  }

  const builderMerge = (target as { [BUILDER_MERGE]?: unknown; } | null)?.[BUILDER_MERGE];

  if (isFunction(builderMerge)) {
    return builderMerge.call(target, style);
  }

  return target;
}
