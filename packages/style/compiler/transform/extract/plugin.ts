import type { CheckImportantOptions, StyleCheckLevel } from '../../../config/config/check';
import { hashString } from '../../../utils/hash';
import type { CompilerRuntimeMode } from '../../compiler';
import type { CompilerOptions } from '../../compiler/types';
import type { CompilerCssCollector } from '../../extract/collector';
import { recordCheckDiagnostic } from '../../utils/check_diagnostics';
import {
  FN_CREATE_EXTRACTED_THEME,
  FN_CREATE_EXTRACTED_TOKEN,
  FN_CREATE_GLOBAL_SHEET,
  FN_CREATE_SHEET,
  FN_STYLE_MERGE,
  FN_STYLE_PLAIN,
  FN_STYLE_RAW,
  FN_WITH_TOKENS,
  IMPORT_EXTRACT,
  STYLE_CSS_IMPORT_PATH,
} from '../../utils/constants';
import { createImportSourceMatcher, type ImportSourceMatcher } from '../../utils/import_source';
import { normalizePath } from '../../utils/path';
import {
  COMPILED_TOKEN_REFERENCE,
  type CompiledTokenReference,
  evaluateEnumDeclaration,
  evaluateNode,
} from '../evaluator/evaluator';
import { getImportedName } from '../syntax';
import { annotateAtRuleDeclaration } from '../syntax/static_ids';
import { BabelCore } from '../utils/babel';
import type { BabelTypes } from '../utils/babel';
import { babelPlugin } from '../utils/babel';
import { getSelectorCompileErrorNode } from '../utils/selector';
import { compileChain, extractStyleChain } from './chain';
import { pruneUnusedStyleImports } from './utils/imports';
import { buildReplacement } from './utils/replacement';
import { recordCompiledBinding } from './utils/slot';
import { type ExtractPluginState, getEvalScope, type HoistedDeclaration } from './utils/state';
import { compileThemeCall } from './utils/theme';
import { annotateTokenDeclaration, compileTokenFactory } from './utils/token';

export type PluginState = BabelCore.PluginPass & ExtractPluginState;

type PluginArgs = {
  options: CompilerOptions;
  collector: CompilerCssCollector;
  mode?: 'extract' | 'collect';
  projectDir: string;
  runtimeMode: CompilerRuntimeMode | null;
  styleFilePath?: string;
  tracer: ExtractTracer;
};

export type ExtractTracer = {
  importSourceMatcher?: ImportSourceMatcher;
  resolveImport(
    babel: typeof BabelCore,
    source: string,
    fromFile: string,
  ): ReturnType<ExtractPluginState['resolveImport']>;
};

export function createExtractPlugin(args: PluginArgs) {
  const { options } = args;
  const mode = args.mode ?? 'extract';

  const matcher = args.tracer.importSourceMatcher ?? createImportSourceMatcher(options.importSources ?? null);
  return babelPlugin<PluginState>((babel) => {
    const { types: t } = babel;

    return {
      pre(this) {
        this.tokenFactoryReplacements = new Map();
        this.styleNames = new Set();
        this.sheetNames = new Set();
        this.styleMetas = new Map();
        this.bindingRecords = new Map();
        this.consumedOverrides = new Set();
        this.enumBindings = new Map();
        this.imports = new Map();
        this.needsExtractImport = false;
        this.usedHelpers = new Set<string>();
        this.hoistedDeclarations = [];
        this.runtimeTokenIndex = 0;
        this.runtimeMode = args.runtimeMode;
        this.options = options;
        this.resolveImport = (source, fromFile) => args.tracer.resolveImport(babel, source, fromFile);
        this.collector = args.collector;
        this.filePath = this.file?.opts?.filename ?? 'unknown';
        this.styleFilePath = args.styleFilePath ?? this.filePath;
        this.sourcemapTrace = options.dev?.sourcemapMode ?? 'style';
        this.fileId = args.runtimeMode === 'rsc-dev'
          ? getProjectFileId(args.projectDir, this.file?.opts?.filename)
          : args.styleFilePath ?? getProjectFileId(args.projectDir, this.file?.opts?.filename);
      },

      visitor: {
        ImportDeclaration(path, state) {
          const source = path.node.source.value;
          // Babel revisits the helper declaration inserted at Program.exit.
          if (source === IMPORT_EXTRACT && !path.node.loc) return;

          path.node.specifiers.forEach((spec) => {
            if (spec.type === 'ImportSpecifier') {
              const imported = getImportedName(spec);
              state.imports.set(spec.local.name, { source, name: imported });
            } else if (spec.type === 'ImportDefaultSpecifier') {
              state.imports.set(spec.local.name, { source, name: 'default' });
            }
          });

          const sourceName = typeof source === 'string' ? source : null;
          if (!sourceName) return;

          path.node.specifiers.forEach((spec) => {
            if (spec.type !== 'ImportSpecifier' && spec.type !== 'ImportDefaultSpecifier') return;

            const imported = spec.type === 'ImportSpecifier'
              ? getImportedName(spec)
              : 'default';

            const meta = matcher({ importer: state.filePath, source: sourceName, name: imported });
            if (meta) {
              state.styleNames.add(spec.local.name);
              state.styleMetas.set(spec.local.name, meta);
            }

            if (
              sourceName === STYLE_CSS_IMPORT_PATH &&
              (imported === FN_CREATE_SHEET || imported === FN_CREATE_GLOBAL_SHEET)
            ) {
              state.sheetNames.add(spec.local.name);
            }
          });
        },

        VariableDeclaration(path, state) {
          state.lexicalScope = path.scope;
          if (path.parentPath?.isExportNamedDeclaration()) return;

          path.node.declarations.forEach((decl) => {
            if (decl.id.type !== 'Identifier' || !decl.init) return;

            const scope = getEvalScope(state);
            const identityState = { ...state, imports: scope.imports, styleNames: scope.styleNames };
            annotateTokenDeclaration(decl, identityState, t);
            annotateAtRuleDeclaration(decl, identityState, t);

            const name = decl.id.name;
            recordLazyBinding(state, name, t.cloneNode(decl.init, true));
          });
        },

        ExportNamedDeclaration(path, state) {
          state.lexicalScope = path.scope;
          if (!path.node.declaration) return;
          if (path.node.declaration.type !== 'VariableDeclaration') return;

          path.node.declaration.declarations.forEach((decl) => {
            if (decl.id.type !== 'Identifier' || !decl.init) return;

            const scope = getEvalScope(state);
            const identityState = { ...state, imports: scope.imports, styleNames: scope.styleNames };
            annotateTokenDeclaration(decl, identityState, t);
            annotateAtRuleDeclaration(decl, identityState, t);

            const name = decl.id.name;
            recordLazyBinding(state, name, t.cloneNode(decl.init, true));
          });
        },

        TSEnumDeclaration(path, state) {
          state.lexicalScope = path.scope;
          const scope = getEvalScope(state);
          const value = evaluateEnumDeclaration(path.node, scope);
          state.bindingRecords.set(path.node.id, { read: () => value });
        },

        CallExpression(path, state) {
          state.lexicalScope = path.scope;
          if (mode === 'extract') {
            try {
              const tokenFactory = compileTokenFactory(path.node, state, t);
              if (tokenFactory) state.tokenFactoryReplacements.set(path.node, tokenFactory);
            } catch (error) {
              throw path.buildCodeFrameError(error instanceof Error ? error.message : String(error));
            }
          }
          if (
            path.parent.type === 'MemberExpression' &&
            !(path.parent.computed)
          ) {
            return;
          }

          const theme = compileThemeCall(path, state, options);

          if (theme) {
            state.collector.add(theme.rule);

            if (mode === 'collect') {
              return;
            }

            state.usedHelpers.add(FN_CREATE_EXTRACTED_THEME);

            path.replaceWith(t.callExpression(
              t.identifier(FN_CREATE_EXTRACTED_THEME),
              [t.stringLiteral(theme.id), t.stringLiteral(theme.className)],
            ));

            path.skip();
            state.needsExtractImport = true;

            return;
          }

          if (!state.styleNames.size && !state.sheetNames.size) return;

          const scope = getEvalScope(state);
          const chain = extractStyleChain(path.node, scope.styleNames!, scope.sheetNames!, scope.bindingNodes);
          if (!chain) return;
          chain.global = chain.kind === 'sheet' && scope.imports.get(chain.rootName)?.name === FN_CREATE_GLOBAL_SHEET;
          if (chain.global) chain.sheetId = state.fileId + ':' + path.node.start;

          if (
            chain.kind === 'slot' &&
            path.parent.type === 'CallExpression' &&
            path.parent.callee === path.node
          ) {
            throw path.buildCodeFrameError(
              'Direct invocation `style.slot(...)()` is not allowed. Assign the slot to a variable first, then call it through that binding.',
            );
          }

          const loc = path.node.loc?.start;
          const meta = scope.styleMetas!.get(chain.rootName);
          if (chain.kind !== 'sheet' && !meta) return;

          scope.consumedOverrides = new Set();
          let result: ReturnType<typeof compileChain>;
          try {
            result = compileChain(
              chain,
              state.fileId,
              loc,
              scope,
              options,
              state.runtimeMode,
              meta ?? null,
              scope.styleNames!,
            );
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const node = getSelectorCompileErrorNode(error);
            throw buildCodeFrameError(path, node ?? path.node, message);
          }
          if (!result) return;

          checkCompiledImportantUsage(result, options.check?.important, (level, message) => {
            recordCheckDiagnostic({ level, message });
            if (level === 'error') throw path.buildCodeFrameError(message);
            console.warn('[fluentic-style] ' + message);
          });

          result.rules.forEach((rule) => {
            state.collector.add(rule);
          });

          if (mode === 'collect') {
            return;
          }

          if (chain.global) {
            if (path.parentPath.isExpressionStatement()) path.parentPath.remove();
            else path.replaceWith(t.unaryExpression('void', t.numericLiteral(0)));
            path.skip();
            return;
          }

          const replacement = createChainReplacement({
            t,
            path,
            state,
            result,
            hoist: options.hoist !== false,
          });
          if (!replacement) return;

          for (const input of scope.consumedOverrides) state.consumedOverrides.add(input);
          recordCompiledBinding(path, state, result, meta);

          if (!replacement.hoist) {
            path.replaceWith(replacement.expression);
            path.skip();
            state.needsExtractImport = true;
            return;
          }

          path.replaceWith(replacement.expression);
          path.skip();

          state.needsExtractImport = true;
        },

        Program: {
          enter(path, state) {
            // Babel does not register TypeScript enums as lexical bindings.
            // Discover them before evaluation so pending enums shadow outer names.
            path.traverse({
              TSEnumDeclaration(enumPath) {
                let enums = state.enumBindings.get(enumPath.scope);
                if (!enums) state.enumBindings.set(enumPath.scope, enums = new Map());
                enums.set(enumPath.node.id.name, enumPath.node.id);
              },
            });
          },
          exit(path, state) {
            if (mode === 'collect') return;

            path.traverse({
              CallExpression(factoryPath) {
                const replacement = state.tokenFactoryReplacements.get(factoryPath.node);
                if (!replacement) return;
                factoryPath.replaceWith(replacement);
                factoryPath.skip();
                state.needsExtractImport = true;
              },
            });
            pruneUnusedStyleInputDeclarations(path, state);
            pruneUnusedStyleImports(path, state);

            if (!state.needsExtractImport) return;

            const helpers = [...state.usedHelpers];
            if (!helpers.length) return;

            const importDecl = t.importDeclaration(
              helpers.map((helper) => t.importSpecifier(t.identifier(helper), t.identifier(helper))),
              t.stringLiteral(IMPORT_EXTRACT),
            );

            path.unshiftContainer('body', importDecl);
            insertHoistedDeclarations(path, state.hoistedDeclarations);
          },
        },
      },
    };
  });
}

function recordLazyBinding(state: ExtractPluginState, name: string, initializer: BabelTypes.Node) {
  const binding = state.lexicalScope.getBinding(name);
  if (!binding) return;
  const scope = getEvalScope(state);
  const bindings = scope.bindings;
  // Keep the declaration's environment, including blockers for shadowing and
  // declarations that have not been visited yet. LazyBindings guards cycles.
  bindings.setLazy(name, () => evaluateNode(initializer, scope));
  let node = initializer;
  while (
    node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' ||
    node.type === 'TSTypeAssertion' || node.type === 'ParenthesizedExpression'
  ) node = node.expression;

  // A const array can still be mutated. Only inline its initializer when
  // the visible uses pass it directly to merge, without writes or aliases.
  const array = node.type === 'ArrayExpression' && binding.constant &&
      binding.referencePaths.every((ref) => {
        const parent = ref.parentPath;
        if (!parent?.isCallExpression()) return false;
        const callee = parent.node.callee;
        return callee.type === 'MemberExpression' && !callee.computed &&
          callee.property.type === 'Identifier' && callee.property.name === FN_STYLE_MERGE;
      })
    ? { node, scope }
    : undefined;
  state.bindingRecords.set(binding.identifier, {
    read: () => bindings.get(name)!,
    node: initializer,
    array,
  });
}

function checkCompiledImportantUsage(
  result: NonNullable<ReturnType<typeof compileChain>>,
  options: CheckImportantOptions | undefined,
  report: (level: Exclude<StyleCheckLevel, false>, message: string) => void,
) {
  if (!options) return;

  let hasRawValue = false;
  let hasOutsideSheet = false;

  for (let i = 0, len = result.rules.length; i < len; i++) {
    const rule = result.rules[i];
    if (!rule.important && /!\s*important\b/i.test(rule.css)) hasRawValue = true;
    if (result.type !== 'sheet' && rule.important) hasOutsideSheet = true;
  }

  if (hasRawValue && options.rawValue) {
    report(
      options.rawValue,
      'Do not write raw "!important" values. Wrap the value with style.important(...) instead.',
    );
  }

  if (hasOutsideSheet && options.outsideSheet) {
    report(
      options.outsideSheet,
      'style.important(...) outside createSheet is discouraged. Prefer style.weight(...) for Fluentic style priority.',
    );
  }
}

function pruneUnusedStyleInputDeclarations(
  path: BabelCore.NodePath<BabelTypes.Program>,
  state: PluginState,
) {
  const dependencies = new Set<BabelTypes.VariableDeclarator>();
  let changed: boolean;
  do {
    changed = false;
    path.scope.crawl();
    path.traverse({
      VariableDeclarator(declaratorPath) {
        const node = declaratorPath.node;
        if (declaratorPath.parentPath?.parentPath?.isExportNamedDeclaration()) return;
        if (node.id.type !== 'Identifier') return;
        state.lexicalScope = declaratorPath.scope;
        const binding = declaratorPath.scope.getBinding(node.id.name);
        if (!binding || !binding.constant || binding.referencePaths.length) return;
        // A slot override inlined into a scope must not be called again on
        // the extracted slot, which no longer accepts the author's inputs.
        const source = state.bindingRecords.get(binding.identifier)?.node;
        if (
          !(source && state.consumedOverrides.has(source)) &&
          !isStyleInputCall(node.init, state) &&
          !(dependencies.has(node) && declaratorPath.get('init').isPure())
        ) return;

        declaratorPath.get('init').traverse({
          ReferencedIdentifier(reference) {
            const dependency = reference.scope.getBinding(reference.node.name);
            if (dependency?.path.isVariableDeclarator()) dependencies.add(dependency.path.node);
          },
        });
        const declarationPath = declaratorPath.parentPath;
        if (!declarationPath?.isVariableDeclaration()) return;
        if (declarationPath.node.declarations.length > 1) declaratorPath.remove();
        else declarationPath.remove();
        changed = true;
      },
    });
  } while (changed);
  path.scope.crawl();
}

function isStyleInputCall(
  node: BabelTypes.Node | null | undefined,
  state: PluginState,
) {
  if (!node || node.type !== 'CallExpression') return false;

  const scope = getEvalScope(state);
  const selectorChain = extractStyleChain(node, scope.styleNames!, scope.sheetNames!, scope.bindingNodes);
  if (selectorChain?.kind === 'selector') {
    return selectorChain.baseArgs.every((arg) => evaluateNode(arg, scope).ok) &&
      selectorChain.methods.every((method) => method.args.every((arg) => evaluateNode(arg, scope).ok));
  }

  const callee = node.callee;
  if (callee.type !== 'MemberExpression' || callee.computed) return false;
  if (callee.object.type !== 'Identifier') return false;
  if (!scope.styleNames!.has(callee.object.name)) return false;

  const property = callee.property;
  if (property.type !== 'Identifier') return false;

  return property.name === FN_STYLE_RAW || property.name === FN_STYLE_PLAIN;
}

function buildCodeFrameError(
  path: BabelCore.NodePath<BabelTypes.Node>,
  node: BabelTypes.Node,
  message: string,
) {
  const hub = path.hub as unknown as {
    buildError: (node: BabelTypes.Node, message: string, ErrorCtor: ErrorConstructor) => Error;
  };

  return hub.buildError(node, message, Error);
}

function getProjectFileId(projectDir: string, filePath: string | null | undefined) {
  if (!filePath) return 'unknown';

  const normalizedProjectDir = normalizePath(projectDir).replace(/\/+$/, '');
  const normalizedFilePath = normalizePath(filePath);
  const prefix = normalizedProjectDir + '/';

  if (normalizedProjectDir && normalizedFilePath.startsWith(prefix)) {
    return normalizedFilePath.slice(prefix.length);
  }

  return normalizedFilePath;
}

type ChainReplacementArgs = {
  t: typeof BabelTypes;
  path: BabelCore.NodePath<BabelTypes.CallExpression>;
  state: ExtractPluginState;
  result: Parameters<typeof buildReplacement>[1];
  hoist: boolean;
};

type ChainReplacement = {
  expression: BabelTypes.Expression;
  hoist: boolean;
};

function createChainReplacement(
  args: ChainReplacementArgs,
): ChainReplacement | null {
  if (!args.hoist || !shouldHoistReplacement(args.path)) {
    const expression = buildReplacement(args.t, args.result, args.state);
    return expression ? { expression, hoist: false } : null;
  }

  const runtimeTokens = createRuntimeTokenCollector(args);
  const hoistedExpression = buildReplacement(args.t, args.result, args.state, {
    getRuntimeToken: runtimeTokens.add,
    getTokenOverride: runtimeTokens.addOverride,
  });

  if (!hoistedExpression) return null;

  const hoisted = args.path.scope.generateUidIdentifier('fluenticStyle');
  args.state.hoistedDeclarations.push({
    declaration: args.t.variableDeclaration('const', [
      args.t.variableDeclarator(hoisted, hoistedExpression),
    ]),
    dependencies: collectHoistDependencies(args.path, [hoistedExpression]),
  });

  if (!runtimeTokens.overrides.length) {
    return {
      expression: args.t.cloneNode(hoisted),
      hoist: true,
    };
  }

  args.state.usedHelpers.add(FN_WITH_TOKENS);

  return {
    expression: args.t.callExpression(args.t.identifier(FN_WITH_TOKENS), [
      args.t.cloneNode(hoisted),
      args.t.arrayExpression(runtimeTokens.overrides),
    ]),
    hoist: true,
  };
}

function shouldHoistReplacement(
  path: BabelCore.NodePath<BabelTypes.CallExpression>,
): boolean {
  return !!path.getFunctionParent();
}

function createRuntimeTokenCollector(
  args: ChainReplacementArgs,
) {
  const tokensByItem = new WeakMap<object, BabelTypes.Identifier>();
  const overrides: BabelTypes.Expression[] = [];

  return {
    overrides,
    addOverride(item: { valueNode: BabelTypes.Expression; value: unknown; }) {
      const reference = (item.value as CompiledTokenReference)[COMPILED_TOKEN_REFERENCE];
      overrides.push(
        args.t.cloneNode(reference?.filePath === args.state.filePath ? reference.expression : item.valueNode, true),
      );
    },
    add(item: object, valueNode: BabelTypes.Expression) {
      if (canHoistRuntimeValue(args.path, valueNode)) {
        return null;
      }

      const token = getRuntimeTokenIdentifier(args, tokensByItem, item);

      overrides.push(
        args.t.callExpression(args.t.cloneNode(token), [args.t.cloneNode(valueNode)]),
      );

      return args.t.cloneNode(token);
    },
  };
}

function canHoistRuntimeValue(
  path: BabelCore.NodePath<BabelTypes.CallExpression>,
  valueNode: BabelTypes.Expression,
): boolean {
  return isHoistSafeRuntimeValueNode(path, valueNode);
}

function isHoistSafeRuntimeValueNode(
  path: BabelCore.NodePath<BabelTypes.CallExpression>,
  node: BabelTypes.Node | null | undefined,
): boolean {
  if (!node) return false;

  switch (node.type) {
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
      return true;

    case 'Identifier': {
      const binding = path.scope.getBinding(node.name);
      // Imported bindings can be live, and mutable module bindings must be read
      // for every call. Only a stable module-local reference can move safely.
      return isProgramBinding(path, node.name) && !!binding?.constant &&
        binding.kind === 'const' && binding.path.parentPath?.isVariableDeclaration() === true &&
        binding.path.parentPath.node.declarations.length === 1;
    }

    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSTypeAssertion':
      return isHoistSafeRuntimeValueNode(path, (node as any).expression);

    default:
      // Even a property of a const object can change or invoke a getter. Likewise,
      // operators can invoke coercion hooks. Keep these reads at the call site.
      return false;
  }
}

function getRuntimeTokenIdentifier(
  args: ChainReplacementArgs,
  tokensByItem: WeakMap<object, BabelTypes.Identifier>,
  item: object,
) {
  const existing = tokensByItem.get(item);
  if (existing) return existing;

  const token = args.path.scope.generateUidIdentifier('fluenticToken');
  const tokenIndex = args.state.runtimeTokenIndex++;
  const tokenId = hashString(`${args.state.fileId}\nruntime:${tokenIndex}`);

  tokensByItem.set(item, token);
  args.state.usedHelpers.add(FN_CREATE_EXTRACTED_TOKEN);
  args.state.hoistedDeclarations.push({
    declaration: args.t.variableDeclaration('const', [
      args.t.variableDeclarator(
        token,
        args.t.callExpression(args.t.identifier(FN_CREATE_EXTRACTED_TOKEN), [
          args.t.stringLiteral(tokenId),
          args.t.nullLiteral(),
        ]),
      ),
    ]),
    dependencies: new Set(),
  });

  return token;
}

function collectHoistDependencies(
  path: BabelCore.NodePath<BabelTypes.CallExpression>,
  nodes: BabelTypes.Node[],
): Set<string> {
  const dependencies = new Set<string>();

  nodes.forEach((node) => {
    collectProgramBindingIdentifiers(path, node, dependencies);
  });

  return dependencies;
}

function collectProgramBindingIdentifiers(
  path: BabelCore.NodePath<BabelTypes.CallExpression>,
  node: BabelTypes.Node | null | undefined,
  dependencies: Set<string>,
) {
  if (!node) return;

  if (node.type === 'Identifier') {
    if (isProgramBinding(path, node.name)) dependencies.add(node.name);
    return;
  }

  if (node.type === 'MemberExpression') {
    collectProgramBindingIdentifiers(path, node.object, dependencies);
    if (node.computed) collectProgramBindingIdentifiers(path, node.property, dependencies);
    return;
  }

  const visitorKeys = BabelCore.types.VISITOR_KEYS[node.type] ?? [];
  visitorKeys.forEach((key) => {
    const child = (node as unknown as Record<string, unknown>)[key];
    if (Array.isArray(child)) {
      child.forEach((item) => collectProgramBindingIdentifiers(path, item as BabelTypes.Node, dependencies));
    } else {
      collectProgramBindingIdentifiers(path, child as BabelTypes.Node, dependencies);
    }
  });
}

function isProgramBinding(
  path: BabelCore.NodePath<BabelTypes.CallExpression>,
  name: string,
): boolean {
  const binding = path.scope.getBinding(name);
  return binding?.scope.block.type === 'Program' &&
    !binding.path.isImportSpecifier() &&
    !binding.path.isImportDefaultSpecifier() &&
    !binding.path.isImportNamespaceSpecifier();
}

function insertHoistedDeclarations(
  path: BabelCore.NodePath<BabelTypes.Program>,
  declarations: HoistedDeclaration[],
) {
  if (!declarations.length) return;

  const body = path.node.body;
  let firstRuntimeIndex = 0;

  while (firstRuntimeIndex < body.length && body[firstRuntimeIndex].type === 'ImportDeclaration') {
    firstRuntimeIndex++;
  }

  let runtimeInsertIndex = firstRuntimeIndex;

  declarations.forEach((item) => {
    let insertIndex = runtimeInsertIndex;

    item.dependencies.forEach((name) => {
      const dependencyIndex = findTopLevelDeclarationIndex(body, name);
      if (dependencyIndex >= insertIndex) {
        insertIndex = dependencyIndex + 1;
      }
    });

    body.splice(insertIndex, 0, item.declaration);
    // A declaration delayed by its own dependencies must not delay unrelated
    // templates. Keep the front insertion point independent of later anchors.
    if (insertIndex === runtimeInsertIndex) runtimeInsertIndex = insertIndex + 1;
  });
}

function findTopLevelDeclarationIndex(
  body: BabelTypes.Program['body'],
  name: string,
): number {
  for (let i = 0; i < body.length; i++) {
    if (statementDeclaresName(body[i], name)) return i;
  }

  return -1;
}

function statementDeclaresName(
  statement: BabelTypes.Statement,
  name: string,
): boolean {
  if (statement.type === 'VariableDeclaration') {
    return statement.declarations.some((decl) => bindingPatternDeclaresName(decl.id as BabelTypes.Node, name));
  }

  if (statement.type === 'ExportNamedDeclaration' && statement.declaration) {
    return statementDeclaresName(statement.declaration, name);
  }

  if (statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') {
    return statement.id?.name === name;
  }

  return false;
}

function bindingPatternDeclaresName(
  node: BabelTypes.Node,
  name: string,
): boolean {
  if (node.type === 'Identifier') return node.name === name;

  if (node.type === 'ObjectPattern') {
    return node.properties.some((prop) => {
      if (prop.type === 'RestElement') return bindingPatternDeclaresName(prop.argument as BabelTypes.Node, name);
      return bindingPatternDeclaresName(prop.value as BabelTypes.Node, name);
    });
  }

  if (node.type === 'ArrayPattern') {
    return node.elements.some((element) => !!element && bindingPatternDeclaresName(element as BabelTypes.Node, name));
  }

  if (node.type === 'AssignmentPattern') {
    return bindingPatternDeclaresName(node.left, name);
  }

  if (node.type === 'RestElement') {
    return bindingPatternDeclaresName(node.argument, name);
  }

  return false;
}
