/** Distinguish repeated code fragments without tying keys to unrelated siblings. */
export function withCodeKeys<T>(items: T[], text: (item: T) => string) {
  const counts = new Map<string, number>();
  return items.map((item) => {
    const value = text(item);
    const occurrence = counts.get(value) ?? 0;
    counts.set(value, occurrence + 1);
    return { item, key: `${occurrence}:${value}` };
  });
}
