import type { StyleFnMeta } from '../../../../style/style';
import type { CompilerRuntimeMode } from '../../../compiler';
import type { CompilerOptions } from '../../../compiler/types';
import type { CompilerCssCollector } from '../../../extract';
import type { ImportSourceMatcher } from '../../../utils/import_source';
import { evalFail, type EvalScope } from '../../evaluator/evaluator';
import { LazyBindings } from '../../evaluator/lazy_bindings';
import type { EvalResult, ImportMap, ResolveImportFn } from '../../evaluator/types';
import type { BabelCore, BabelTypes } from '../../utils/babel';

export type HoistedDeclaration = {
  declaration: BabelTypes.Statement;
  dependencies: Set<string>;
};

export type ExtractPluginState = {
  consumedOverrides: Set<BabelTypes.Node>;
  tokenFactoryReplacements: Map<BabelTypes.CallExpression, BabelTypes.Expression>;
  fileId: string;
  filePath: string;
  styleFilePath: string;
  sourcemapTrace: 'style' | 'value';
  styleNames: Set<string>;
  sheetNames: Set<string>;
  styleMetas: Map<string, StyleFnMeta>;
  lexicalScope: BabelCore.NodePath['scope'];
  bindingRecords: Map<BabelTypes.Identifier, {
    read: () => EvalResult;
    node?: BabelTypes.Node;
    array?: { node: BabelTypes.ArrayExpression; scope: EvalScope; };
  }>;
  enumBindings: Map<BabelCore.NodePath['scope'], Map<string, BabelTypes.Identifier>>;
  imports: ImportMap;
  needsExtractImport: boolean;
  usedHelpers: Set<string>;
  importSourceMatcher: ImportSourceMatcher;
  resolveImport: ResolveImportFn;
  collector: CompilerCssCollector;
  hoistedDeclarations: HoistedDeclaration[];
  runtimeTokenIndex: number;
  runtimeMode: CompilerRuntimeMode | null;
  options: CompilerOptions;
};

export type LexicalEvalState = Pick<
  ExtractPluginState,
  | 'lexicalScope'
  | 'enumBindings'
  | 'imports'
  | 'bindingRecords'
  | 'resolveImport'
  | 'filePath'
  | 'styleFilePath'
  | 'sourcemapTrace'
  | 'styleNames'
  | 'sheetNames'
  | 'styleMetas'
  | 'runtimeMode'
  | 'options'
>;

export function getEvalScope(state: LexicalEvalState): EvalScope & { bindings: LazyBindings; } {
  // Names are only a view of the bindings visible at this exact lexical scope.
  // Stored values are keyed by declaration identity, never shared by spelling.
  const bindings = new LazyBindings();
  const bindingNodes = new Map<string, BabelTypes.Node>();
  let localArrays: EvalScope['localArrays'];
  const imports: ImportMap = new Map();
  const seen = new Set<string>();
  for (let lexical = state.lexicalScope; lexical; lexical = lexical.parent) {
    const local = new Map(Object.entries(lexical.bindings).map(([name, binding]) => [name, binding.identifier]));
    for (const [name, id] of state.enumBindings.get(lexical) ?? []) local.set(name, id);
    for (const [name, id] of local) {
      if (seen.has(name)) continue;
      seen.add(name);
      const binding = lexical.bindings[name];
      if (binding?.kind === 'module' && state.imports.has(name)) {
        imports.set(name, state.imports.get(name)!);
        continue;
      }
      const record = state.bindingRecords.get(id);
      if (record && (!binding || binding.constant)) {
        bindings.setLazy(name, record.read);
        if (record.node) bindingNodes.set(name, record.node);
        if (record.array) (localArrays ??= new Map()).set(name, record.array);
      } else {
        // Parameters, patterns, mutable bindings and pending declarations block
        // outer bindings even when they cannot be evaluated statically.
        bindings.set(name, evalFail(`Cannot statically resolve binding: ${name}`));
      }
    }
  }
  return {
    bindings,
    imports,
    resolveImport: state.resolveImport,
    filePath: state.filePath,
    styleFilePath: state.styleFilePath,
    sourcemapTrace: state.sourcemapTrace,
    styleNames: new Set([...state.styleNames].filter((name) => imports.has(name))),
    sheetNames: new Set([...state.sheetNames].filter((name) => imports.has(name))),
    styleMetas: new Map([...state.styleMetas].filter(([name]) => imports.has(name))),
    bindingNodes,
    localArrays,
    runtimeMode: state.runtimeMode,
    tokenNameFormat: state.options.css?.tokenNameFormat ?? null,
  };
}

export function setCompiledBinding(state: ExtractPluginState, name: string, value: EvalResult) {
  const binding = state.lexicalScope.getBinding(name);
  if (!binding) return;
  const previous = state.bindingRecords.get(binding.identifier);
  state.bindingRecords.set(binding.identifier, { ...previous, read: () => value });
}
