import * as fs from 'node:fs';
import path from 'node:path';
import { ResolverFactory } from 'oxc-resolver';

export type ResolveFileInfo = {
  source: string;
  fromFile: string;
};

export type ResolvedFile = {
  filePath: string;
  content: string;
  mtimeMs: number;
};

export type ResolveFileFn = (info: ResolveFileInfo) => ResolvedFile | null;

const contentCache = new Map<string, ResolvedFile>();
const paths = new Map<string, Map<string, string | null>>();
type ResolutionObserver = (
  source: string,
  fromFile: string,
  result: ResolvedFile | { filePath: string | null; } | null,
) => void;
let resolutionObserver: ResolutionObserver | null = null;

/** Synchronous extraction only; restore the previous observer even when extraction throws. */
export function observeFileResolutions<T>(
  observer: ResolutionObserver,
  run: () => T,
): T {
  const previous = resolutionObserver;
  resolutionObserver = (source, fromFile, result) => {
    previous?.(source, fromFile, result);
    observer(source, fromFile, result);
  };
  try {
    return run();
  } finally {
    resolutionObserver = previous;
  }
}

const resolver = new ResolverFactory({
  // Static evaluation needs executable values, never declaration-only exports.
  conditionNames: ['import', 'module', 'default'],
  extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'],
  mainFiles: ['index'],
  tsconfig: 'auto',
});

export function clearResolverCache(): void {
  paths.clear();
  contentCache.clear();
  resolver.clearCache();
}

export function resolveFile(
  source: string,
  fromFile: string,
): ResolvedFile | null {
  const result = readResolvedFile(source, fromFile);
  resolutionObserver?.(source, fromFile, result);
  return result;
}

function readResolvedFile(source: string, fromFile: string): ResolvedFile | null {
  const filePath = resolveFilePath(source, fromFile);
  if (!filePath) return null;

  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return null;
  }

  if (!stat.isFile()) return null;

  const cached = contentCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs) return cached;

  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }

  const resolved: ResolvedFile = {
    filePath,
    content,
    mtimeMs: stat.mtimeMs,
  };

  contentCache.set(filePath, resolved);

  return resolved;
}

/** Match the resolver's canonical paths, including symlinked project roots. */
export function prepareImportPath(file: string, root?: string): string {
  const target = root === undefined ? path.normalize(file) : path.resolve(root, file);
  if (!path.isAbsolute(target)) return target;
  try {
    return fs.realpathSync.native(target);
  } catch {
    // A generated file may not exist yet.
    return target;
  }
}

/** Resolve a factory import without reading or hashing module contents. */
export function resolveImportPath(source: string, fromFile: string): string | null {
  let imports = paths.get(fromFile);
  if (!imports) paths.set(fromFile, imports = new Map());
  let file = imports.get(source);
  if (file === undefined) {
    file = resolveFilePath(source, fromFile);
    imports.set(source, file);
  }
  resolutionObserver?.(source, fromFile, { filePath: file });
  return file;
}

function resolveFilePath(source: string, fromFile: string): string | null {
  try {
    return resolver.resolveFileSync(fromFile, source).path ?? null;
  } catch {
    return null;
  }
}
