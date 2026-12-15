import picomatch from 'picomatch';
import { PrioritySelectors } from '../../selector/presets';
import { getStyleFnMeta, type StyleFnMeta, type StyleFnWithMeta } from '../../style/style';
import { isFunction, toArray } from '../../utils/object';
import { FN_STYLE, IMPORT_PATHS } from './constants';

export type ImportSourceInfo = {
  name: string;
  source: string;
  importer: string;
  /** Resolved module path, computed on first access. */
  file: string | null;
};

type ImportBinding = Omit<ImportSourceInfo, 'file'>;
type SourceEntry = Map<string, StyleFnMeta> | StyleFnMeta;

export type ImportSourcePattern = string | RegExp;
export type ImportSourceCheckFn = (args: ImportSourceInfo) => boolean;

export type ImportSource =
  & ({
    styleFn: StyleFnWithMeta;
    meta?: never;
  } | {
    styleFn?: never;
    meta: StyleFnMeta;
  })
  & {
    /** Base directory for relative file paths. */
    root?: string;
    /** Exact paths including extensions. Use absolute paths when omitting root. */
    file?: string | string[];
    source?: ImportSourcePattern | ImportSourcePattern[];
    name?: string | string[];
    check?: ImportSourceCheckFn;
  };

type FileResolver = {
  prepare(file: string, root?: string): string;
  resolve(source: string, importer: string): string | null;
};

type TrackPath = (source: string, importer: string, file: string | null) => void;

export type ImportSourceMatcherState = {
  byFile: Map<string, SourceEntry>;
  fileNames: Set<string>;
  anyFileName: boolean;
  bySource: Map<string, SourceEntry>;
  sourcePatterns: [SourceMatchFn, SourceEntry][];
  globalNames: Map<string, StyleFnMeta>;
  checks: [ImportSourceCheckFn, StyleFnMeta][];
};

export type ImportSourceMatcher = (binding: ImportBinding, track?: TrackPath) => StyleFnMeta | null;
type SourceMatchFn = (source: string) => boolean;

const DefaultStyleFnMeta: StyleFnMeta = {
  mode: 'StyleObject',
  selectors: PrioritySelectors,
  transform: null,
};

export function createImportSourceMatcher(
  importSources: ImportSource[] | null,
  resolver?: FileResolver,
): ImportSourceMatcher {
  const state: ImportSourceMatcherState = {
    byFile: new Map(),
    fileNames: new Set(),
    anyFileName: false,
    bySource: new Map(),
    sourcePatterns: [],
    globalNames: new Map(),
    checks: [],
  };

  addImportSourceEntry(state, {
    source: IMPORT_PATHS,
    name: FN_STYLE,
    meta: DefaultStyleFnMeta,
  });

  importSources?.forEach((entry) => {
    const meta = entry.meta ?? (entry.styleFn ? getStyleFnMeta(entry.styleFn) : null);
    if (!meta) return;

    addImportSourceEntry(state, { ...entry, meta }, resolver);
  });

  if (!state.byFile.size && !state.checks.length) {
    return ({ source, name }) => matchImportSource(state, source, name);
  }

  return ({ source, name, importer }, track) => {
    const matchFile = state.anyFileName || state.fileNames.has(name);
    if (!matchFile && !state.checks.length) return matchImportSource(state, source, name);
    let file: string | null | undefined;
    const getFile = () => {
      if (file === undefined) {
        file = resolver?.resolve(source, importer) ?? null;
        track?.(source, importer, file);
      }
      return file;
    };

    if (matchFile) {
      const path = getFile();
      if (path !== null) {
        const entry = state.byFile.get(path);
        const meta = entry instanceof Map ? entry.get(name) : entry;
        if (meta) return meta;
      }
    }

    const match = matchImportSource(state, source, name);
    if (match || !state.checks.length) return match;
    for (const [check, meta] of state.checks) {
      if (
        check({
          source,
          name,
          importer,
          get file() {
            return getFile();
          },
        })
      ) return meta;
    }
    return null;
  };
}

function addImportSourceEntry(
  state: ImportSourceMatcherState,
  entry: Omit<ImportSource, 'styleFn' | 'meta'> & { meta: StyleFnMeta; },
  resolver?: FileResolver,
) {
  const sourceList = entry.source ? toArray(entry.source) : [];
  const nameList = entry.name ? toArray(entry.name) : [];
  const hasSources = sourceList.length > 0;
  const hasNames = nameList.length > 0;

  if (entry.file !== undefined) {
    for (const file of toArray(entry.file)) {
      const key = resolver ? resolver.prepare(file, entry.root) : file;
      if (!hasNames) {
        state.anyFileName = true;
        state.byFile.set(key, entry.meta);
      }
      for (const name of nameList) {
        state.fileNames.add(name);
        addExactPair(state.byFile, key, name, entry.meta);
      }
    }
    // A file-scoped name must never become a global match.
    if (!hasSources) return;
  }

  if (hasSources && hasNames) {
    sourceList.forEach((source) => {
      nameList.forEach((name) => {
        addSourceNamePair(state, source, name, entry.meta);
      });
    });
    return;
  }

  if (hasSources) {
    sourceList.forEach((source) => {
      addSourceEntry(state, source, entry.meta);
    });

    return;
  }

  if (hasNames) {
    nameList.forEach((name) => {
      state.globalNames.set(name, entry.meta);
    });
  }

  if (isFunction(entry.check)) {
    state.checks.push([entry.check, entry.meta]);
  }
}

function matchImportSource(
  state: ImportSourceMatcherState,
  source: string,
  name: string,
) {
  const sourceNames = state.bySource.get(source);

  if (sourceNames && !(sourceNames instanceof Map)) return sourceNames;
  if (sourceNames instanceof Map) {
    const meta = sourceNames.get(name);
    if (meta) return meta;
  }

  const globalMeta = state.globalNames.get(name);
  if (globalMeta) return globalMeta;

  let p = 0;

  while (p < state.sourcePatterns.length) {
    const [match, sourceMeta] = state.sourcePatterns[p];

    if (match(source)) {
      if (sourceMeta instanceof Map) {
        const meta = sourceMeta.get(name);
        if (meta) return meta;
      } else {
        return sourceMeta;
      }
    }

    p++;
  }

  return null;
}

function addSourceNamePair(
  state: ImportSourceMatcherState,
  source: ImportSourcePattern,
  name: string,
  meta: StyleFnMeta,
) {
  if (!source || !name) return;

  if (typeof source !== 'string' || isGlobPattern(source)) {
    const map = new Map<string, StyleFnMeta>();
    map.set(name, meta);
    state.sourcePatterns.push([createSourceMatch(source), map]);
    return;
  }

  addExactPair(state.bySource, source, name, meta);
}

function addExactPair(
  entries: ImportSourceMatcherState['bySource'],
  source: string,
  name: string,
  meta: StyleFnMeta,
) {
  const existing = entries.get(source);
  if (existing && !(existing instanceof Map)) return;

  const next = existing || new Map<string, StyleFnMeta>();

  next.set(name, meta);
  entries.set(source, next);
}

function addSourceEntry(
  state: ImportSourceMatcherState,
  source: ImportSourcePattern,
  meta: StyleFnMeta,
) {
  if (typeof source !== 'string' || isGlobPattern(source)) {
    state.sourcePatterns.push([createSourceMatch(source), meta]);
    return;
  }

  state.bySource.set(source, meta);
}

function createSourceMatch(source: ImportSourcePattern): SourceMatchFn {
  if (source instanceof RegExp) {
    const regex = new RegExp(source.source, source.flags);
    return (value) => {
      regex.lastIndex = 0;
      return regex.test(value);
    };
  }

  return picomatch(source, {
    contains: true,
    dot: true,
  });
}

function isGlobPattern(source: string) {
  return /[*?[\]{}]/.test(source) || /[!+@?*]\(/.test(source);
}
