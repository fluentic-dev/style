import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  createPluginCompiler,
  DEFAULT_TRANSFORM_INCLUDE_PATTERN,
  getPluginCacheDir,
  invalidateFiles,
  PLUGIN_NAME,
  type PluginCompiler,
  type PluginOptions,
  resolvePluginSourcemapFilePath,
  transformCssOutput,
} from '../../utils';
import { hasCssMarker, replaceCssMarker } from '../../utils/cssMarker';
import {
  getPluginBuildConfig,
  getPluginBuildDevConfig,
  getStyleEntryDefines,
  getStyleRuntimeMode,
} from '../../utils/runtimeEntry';
import { getSourcemapSidecar, type SourcemapSidecar } from '../../utils/sidecar';
import { parseBundlerSourceMap, resolveDevSourcemapMode } from '../../utils/sourcemap';
import {
  CSS_MODULE_ID,
  isVirtualModuleRequest,
  loadVirtualModule,
  RUNTIME_MODULE_ID,
  VIRTUAL_MODULE_REQUEST_PATTERN,
} from '../../utils/virtual';

export type FarmPluginOptions = PluginOptions & {
  dev?: boolean;
};

export { CssPropPresets } from '../../utils';
export type { CompilerCssPropOptions } from '../../utils';
export type { FarmPluginOptions as PluginOptions };

type FarmUserConfig = {
  compilation?: {
    define?: Record<string, unknown>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

type FarmResource = {
  name: string;
  bytes: number[];
  emitted: boolean;
  resourceType: string;
  origin: {
    type: 'ResourcePot' | 'Module';
    value: string;
  };
};

type FarmResourcesMap = Record<string, FarmResource>;

export default plugin;

export function plugin(options: FarmPluginOptions = {}) {
  const dev = options.dev ?? false;
  const extract = !dev;
  const buildConfig = getPluginBuildConfig(options);
  const buildDevConfig = getPluginBuildDevConfig(options);
  const runtimeMode = getStyleRuntimeMode(dev);
  const projectDir = process.cwd();
  const cacheDir = getPluginCacheDir(projectDir, options.cache?.location);

  let extractedCss = '';
  let attachedTo: string | undefined;
  let hasMarkerModule = false;
  let state: PluginCompiler | null = null;
  let sourcemapSidecar: SourcemapSidecar | null = null;

  const ensureSidecar = () => {
    const devSourcemap = resolveDevSourcemapMode(options.devSourcemap, dev);

    if (!sourcemapSidecar && devSourcemap === 'sidecarServer') {
      sourcemapSidecar = getSourcemapSidecar({ projectDir, cacheDir });
    }

    return devSourcemap;
  };

  const getState = () => {
    if (state) return state;

    const devSourcemap = ensureSidecar();

    const getSourcemapFilePath = resolvePluginSourcemapFilePath(
      options.getSourcemapFilePath,
      sourcemapSidecar,
    );

    const pluginOptions: PluginOptions = {
      ...options,
      devSourcemap,
      getSourcemapFilePath,
    };

    state = createPluginCompiler({
      projectDir,
      cacheDir,
      dev,
      options: pluginOptions,
      runtimeMode,
    });

    return state;
  };

  return {
    name: PLUGIN_NAME,
    priority: 101,

    async config(config: FarmUserConfig) {
      ensureSidecar();
      await sourcemapSidecar?.ensureStarted();

      return {
        ...config,
        compilation: {
          ...config.compilation,
          define: {
            ...config.compilation?.define,
            ...getStyleEntryDefines(
              buildConfig,
              buildDevConfig,
              sourcemapSidecar?.getBaseUrl() || null,
            ),
          },
        },
      };
    },

    buildStart: {
      async executor() {
        getState();
        await sourcemapSidecar?.ensureStarted();
      },
    },

    resolve: {
      filters: {
        sources: [VIRTUAL_MODULE_REQUEST_PATTERN],
        importers: ['.*'],
      },
      executor(params: { source: string; }) {
        if (
          !isVirtualModuleRequest(params.source, RUNTIME_MODULE_ID) &&
          !isVirtualModuleRequest(params.source, CSS_MODULE_ID)
        ) return null;

        return {
          resolvedPath: params.source,
          sideEffects: true,
          external: false,
          meta: {},
        };
      },
    },

    load: {
      filters: { resolvedPaths: [VIRTUAL_MODULE_REQUEST_PATTERN] },
      executor(params: { resolvedPath: string; }) {
        const content = loadVirtualModule(
          params.resolvedPath,
          extract,
          extract ? CSS_MODULE_ID : null,
        );

        if (content == null) return null;
        if (hasCssMarker(content)) hasMarkerModule = true;

        return {
          content,
          moduleType: params.resolvedPath.endsWith('.css') ? 'css' : 'js',
        };
      },
    },

    transform: {
      filters: {
        resolvedPaths: [DEFAULT_TRANSFORM_INCLUDE_PATTERN],
        moduleTypes: ['.*'],
      },
      async executor(
        params: {
          content: string;
          resolvedPath: string;
          query?: Array<[string, string]>;
          sourceMap?: string;
        },
      ) {
        const current = getState();
        await sourcemapSidecar?.ensureStarted();

        const id = appendQuery(params.resolvedPath, params.query);
        const result = current.transform(
          params.content,
          id,
          parseBundlerSourceMap(params.sourceMap),
        );

        if (!result) return null;

        return {
          content: result.code,
          moduleType: getModuleType(params.resolvedPath),
          sourceMap: result.map ?? undefined,
        };
      },
    },

    renderStart: {
      async executor() {
        attachedTo = undefined;
        extractedCss = await transformCssOutput(
          state?.compiler.getExtractedCss() ?? '',
          options.cssOutput,
          'fluentic-style.css',
        );
      },
    },

    renderResourcePot: {
      filters: { resourcePotTypes: ['css'] },
      executor({ content, resourcePotInfo }: { content: string; resourcePotInfo: { id: string; }; }) {
        // Render before Farm computes the resource hash. If a virtual sheet
        // was imported, wait for its resource instead of taking a lazy chunk.
        if (!extractedCss || attachedTo) return null;
        const marker = hasCssMarker(content);
        if (hasMarkerModule && !marker) return null;
        attachedTo = resourcePotInfo.id;
        return {
          content: marker
            ? replaceCssMarker(content, extractedCss)
            : `${content}\n${extractedCss}`,
        };
      },
    },

    finalizeResources: {
      executor({ resourcesMap }: { resourcesMap: FarmResourcesMap; }) {
        if (!extractedCss) return;
        const sheet = attachedTo &&
          Object.values(resourcesMap).find((resource) =>
            resource.resourceType === 'css' && resource.origin.value === attachedTo
          );
        if (!sheet) return emitStandaloneCss(resourcesMap, extractedCss);
        injectCssLink(resourcesMap, sheet.name);
        return resourcesMap;
      },
    },

    updateModules: {
      executor(param: { paths?: Array<[string, number | string]>; }) {
        const current = state;
        const files = param.paths?.map((item) => item[0]) ?? [];
        if (!current || !files.length) return;

        invalidateFiles(current.compiler, files);
        current.filter.clear();
      },
    },
  };
}

function appendQuery(id: string, query: Array<[string, string]> | undefined) {
  if (!query?.length) return id;

  const params = new URLSearchParams(query);
  return `${id}?${params.toString()}`;
}

function getModuleType(filePath: string) {
  const ext = path.extname(filePath);

  if (ext === '.tsx') return 'tsx';
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return 'ts';
  if (ext === '.jsx') return 'jsx';
  return 'js';
}

function emitStandaloneCss(resourcesMap: FarmResourcesMap, css: string) {
  const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
  const name = `fluentic-style.${hash}.css`;
  resourcesMap[name] = {
    name,
    bytes: textToBytes(css),
    emitted: false,
    resourceType: 'css',
    origin: { type: 'Module', value: PLUGIN_NAME },
  };
  injectCssLink(resourcesMap, name);
  return resourcesMap;
}

function injectCssLink(resourcesMap: FarmResourcesMap, cssFileName: string) {
  for (const resource of Object.values(resourcesMap)) {
    if (resource.resourceType !== 'html' && !resource.name.endsWith('.html')) continue;

    const html = bytesToText(resource.bytes);
    const href = `/${cssFileName}`;
    if (html.includes(`${cssFileName}"`) || html.includes(`${cssFileName}'`)) continue;

    const tag = `<link rel="stylesheet" href="${href}" data-fluentic-style>`;
    const nextHtml = html.includes('</head>')
      ? html.replace('</head>', `${tag}</head>`)
      : `${tag}${html}`;

    resource.bytes = textToBytes(nextHtml);
  }
}

function bytesToText(bytes: number[]) {
  return Buffer.from(bytes).toString('utf8');
}

function textToBytes(text: string) {
  return Array.from(Buffer.from(text));
}
