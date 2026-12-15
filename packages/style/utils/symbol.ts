/* @__NO_SIDE_EFFECTS__ */
export function symbol<T extends symbol>(name: string): T {
  return Symbol.for(`@fluentic/style.${name}`) as T;
}
