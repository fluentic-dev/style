import type { Plugin } from 'vite';
import { invalidateFiles, PLUGIN_NAME, type PluginOptions, transformCssOutput } from '../../utils';
import { hasCssMarker, replaceCssMarker } from '../../utils/cssMarker';
import { createTransformHookFilter } from '../../utils/filter';
import { formatError } from '../../utils/misc';
import { getVirtualModuleId, RESOLVED_RUNTIME_MODULE_ID } from '../../utils/virtual';
import { createVitePluginState } from './state';

export { CssPropPresets } from '../../utils';
export type { CompilerCssPropOptions, PluginCssOptions, PluginOptions } from '../../utils';

type CssEntry = {
  source: string;
  update: (css: string) => Promise<void>;
};

export default plugin;

export function plugin(options: PluginOptions = {}): Plugin {
  const state = createVitePluginState(options);

  let marker: CssEntry | undefined;
  const styles = new Map<string, CssEntry>();

  return {
    name: PLUGIN_NAME,
    enforce: 'pre',

    async config(config, env) {
      return state.getConfig(config, env);
    },

    configResolved(resolvedConfig) {
      state.setConfig(resolvedConfig);
      if (state.isServe()) return;

      // Vite stores processed CSS in vite:css-post during transform. Keep the
      // original input so we can refresh that entry once all JS has compiled,
      // before renderChunk minifies, emits and hashes CSS in either split mode.
      const post = resolvedConfig.plugins.find((item) => item.name === 'vite:css-post');
      const hook = post?.transform;
      if (!post || !hook) throw new Error(formatError('Missing Vite CSS transform.'));
      const transform = typeof hook === 'function' ? hook : hook.handler;
      const capture: typeof transform = async function(source, id, ...args) {
        const result = await transform.call(this, source, id, ...args);
        if (result && typeof result === 'object' && result.moduleSideEffects === 'no-treeshake') {
          const entry = {
            source,
            update: async (css: string) => {
              await transform.call(this, css, id, ...args);
            },
          };
          if (hasCssMarker(source)) {
            marker = entry;
            styles.clear();
          } else if (!marker) styles.set(id, entry);
        }
        return result;
      };
      post.transform = typeof hook === 'function' ? capture : { ...hook, handler: capture };
    },

    async buildStart() {
      state.getState();
      await state.ensureSidecarStarted();
    },

    resolveId(id) {
      return getVirtualModuleId(id);
    },

    async load(id) {
      if (getVirtualModuleId(id) === RESOLVED_RUNTIME_MODULE_ID) {
        await state.ensureSidecarStarted();
        return state.loadRuntimeModule();
      }
    },

    handleHotUpdate(ctx) {
      const current = state.getCurrentState();
      if (!current) return;

      invalidateFiles(current.compiler, [ctx.file]);
      current.filter.clear();
    },

    transformIndexHtml: {
      order: 'pre',
      handler() {
        return state.getHtmlEntryScript();
      },
    },

    transform: {
      filter: createTransformHookFilter(options),
      async handler(code, id) {
        const current = state.getState();
        if (!current.filter(id)) return null;
        if (current.dev) await state.ensureSidecarStarted();

        let result: ReturnType<typeof current.transform>;
        try {
          result = current.transform(code, id);
        } catch (error) {
          this.error(toCleanViteError(error, id));
        }
        if (!result) return null;

        return {
          code: result.code,
          map: result.map ? JSON.parse(result.map) : null,
        };
      },
    },

    async renderStart() {
      if (state.isServe()) return;
      const css = await transformCssOutput(
        state.getState().compiler.getExtractedCss(),
        options.cssOutput,
        'fluentic-style.css',
      );
      if (marker) {
        await marker.update(replaceCssMarker(marker.source, css));
        return;
      }

      if (!styles.size && !css) return;

      // A library entry may have no HTML marker. Prefer statically imported
      // styles so a lazy chunk cannot win a race with the entry stylesheet.
      const pending = Array.from(this.getModuleIds()).filter((id) => this.getModuleInfo(id)?.isEntry);
      let fallback: CssEntry | undefined;
      const visited = new Set<string>();
      for (const id of pending) {
        if (visited.has(id)) continue;
        visited.add(id);
        fallback = styles.get(id);
        if (fallback) break;
        pending.push(...this.getModuleInfo(id)?.importedIds ?? []);
      }
      fallback ??= styles.values().next().value;
      if (fallback) {
        await fallback.update(css ? `${fallback.source}\n${css}` : fallback.source);
      } else if (css) {
        this.warn(formatError('Import a CSS file from your app entry to include extracted CSS.'));
      }
    },
  };
}

function toCleanViteError(error: unknown, id: string) {
  const message = error instanceof Error ? error.message : String(error);

  return {
    id,
    message,
    stack: '',
  };
}
