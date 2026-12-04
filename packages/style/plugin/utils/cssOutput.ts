import type { Features, Targets, TransformOptions } from 'lightningcss';

export type CssOutputTargets = Targets | string | string[];

export type CssOutputOptions = {
  targets?: CssOutputTargets;
  vendorPrefixes?: boolean;
  minify?: boolean;
  lightningcss?: Partial<
    Omit<
      TransformOptions<Record<string, never>>,
      'code' | 'filename' | 'minify' | 'targets'
    >
  >;
};

export type PluginCssOutputOptions = CssOutputOptions;

export async function transformCssOutput(
  css: string,
  options: PluginCssOutputOptions | undefined,
  filename: string,
): Promise<string> {
  if (typeof options === 'boolean') {
    throw new TypeError(
      'cssOutput expects an object. Use { targets: "defaults" } for compatibility or {} to skip processing.',
    );
  }
  if (!css || !options) return css;
  const { targets, minify, vendorPrefixes, lightningcss: advanced } = options;
  if (!targets && !minify && !vendorPrefixes && !Object.keys(advanced ?? {}).length) return css;

  const lightningcss = await import('lightningcss');
  const requested = targets ?? (vendorPrefixes ? 'defaults' : undefined);
  const resolvedTargets = typeof requested === 'string' || Array.isArray(requested)
    ? lightningcss.browserslistToTargets((await import('browserslist')).default(requested))
    : requested;
  const exclude = getLightningExclude(lightningcss.Features, options);

  const result = lightningcss.transform({
    filename,
    code: new TextEncoder().encode(css),
    ...advanced,
    targets: resolvedTargets,
    minify,
    exclude,
  });

  return new TextDecoder().decode(result.code);
}

function getLightningExclude(
  features: typeof Features,
  options: CssOutputOptions,
) {
  const exclude = options.lightningcss?.exclude ?? 0;

  return options.vendorPrefixes === false
    ? exclude | features.VendorPrefixes
    : exclude;
}
