export const SIDECAR_URL_GLOBAL_SYMBOL = 'FLUENTIC_STYLE_SIDECAR_URL';

export const DEFAULT_CACHE_TTL = 300_000;

export function getCacheTTL(cache: boolean | number) {
  return cache === true ? DEFAULT_CACHE_TTL : cache === false ? 0 : Math.max(cache, 0);
}
