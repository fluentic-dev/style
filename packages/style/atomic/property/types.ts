import { LayerPropertyPriorities } from '../layer';

export type PropertyPriorityMap<T extends string = string> = Partial<Record<T, number>>;

export const {
  reset: RESET,
  shorthand: SHORTHAND,
  axis: AXIS,
  intermediate: INTERMEDIATE,
  aspect: ASPECT,
  axisAspect: AXIS_ASPECT,
  longhand: LONGHAND,
} = LayerPropertyPriorities;
