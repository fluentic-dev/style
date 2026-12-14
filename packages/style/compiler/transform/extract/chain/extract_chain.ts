import { FN_STYLE_MERGE, FN_STYLE_SCOPE, FN_STYLE_SELECTOR, FN_STYLE_SLOT } from '../../../utils/constants';
import type { BabelTypes } from '../../utils/babel';

export const STATIC_MERGE_METHOD = '$$style.merge';

export type StyleChainMethod = {
  name: string;
  args: BabelTypes.Node[];
  nameNode: BabelTypes.Node;
};

export type StyleChainParseResult = {
  global?: boolean;
  sheetId?: string;
  slotOrigin?: BabelTypes.Node;
  kind: 'style' | 'slot' | 'scope' | 'sheet' | 'selector';
  rootName: string;
  baseArgs: BabelTypes.Node[];
  methods: StyleChainMethod[];
} | null;

export type StyleSlotRef = {
  kind: 'slot-ref';
  slotId: string;
  methods: StyleChainMethod[];
};

export function extractStyleChain(
  node: BabelTypes.Node,
  styleNames: Set<string>,
  sheetNames: Set<string> = new Set(),
  bindings?: ReadonlyMap<string, BabelTypes.Node>,
): StyleChainParseResult {
  if (node.type !== 'CallExpression') return null;

  const callee = node.callee;

  if (callee.type === 'CallExpression') {
    const target = extractStyleChain(callee, styleNames, sheetNames, bindings);
    if (
      target?.kind !== 'selector' || target.baseArgs.length !== 1 ||
      target.methods.length !== 0
    ) return null;

    // style.selector(selector)(styles) is the inline form of a selector target call.
    return {
      ...target,
      baseArgs: [...target.baseArgs, ...(node.arguments as BabelTypes.Node[])],
    };
  }

  if (callee.type === 'Identifier' && styleNames.has(callee.name)) {
    return { kind: 'style', rootName: callee.name, baseArgs: node.arguments as BabelTypes.Node[], methods: [] };
  }

  if (callee.type === 'Identifier' && sheetNames.has(callee.name)) {
    return { kind: 'sheet', rootName: callee.name, baseArgs: node.arguments as BabelTypes.Node[], methods: [] };
  }

  if (callee.type === 'MemberExpression' && !callee.computed) {
    const prop = callee.property.type === 'Identifier'
      ? callee.property.name
      : null;

    if (!prop) return null;

    const obj = callee.object;

    if (obj.type === 'Identifier' && styleNames.has(obj.name)) {
      if (prop === FN_STYLE_SLOT) {
        return { kind: 'slot', rootName: obj.name, baseArgs: node.arguments as BabelTypes.Node[], methods: [] };
      }
      if (prop === FN_STYLE_SCOPE) {
        return { kind: 'scope', rootName: obj.name, baseArgs: node.arguments as BabelTypes.Node[], methods: [] };
      }
      if (prop === FN_STYLE_SELECTOR) {
        return { kind: 'selector', rootName: obj.name, baseArgs: node.arguments as BabelTypes.Node[], methods: [] };
      }
      if (prop !== FN_STYLE_MERGE) return null;

      const target = node.arguments[0] as BabelTypes.Node | undefined;
      if (!target) return null;

      // Resolve only immutable local targets. Every hop must move to an earlier
      // declaration, preventing cycles and reads before initialization.
      const init = target.type === 'Identifier' ? bindings?.get(target.name) : undefined;
      if (init && (init.loc?.end.index ?? Infinity) > (target.loc?.start.index ?? -1)) return null;
      const targetChain = extractStyleChain(init ?? target, styleNames, sheetNames, bindings);
      if (!targetChain) return null;

      return {
        ...targetChain,
        ...(init && targetChain.kind === 'slot' ? { slotOrigin: targetChain.slotOrigin ?? init } : {}),
        methods: targetChain.methods.concat(
          (node.arguments.slice(1) as BabelTypes.Node[]).map((arg) => ({
            name: STATIC_MERGE_METHOD,
            args: [arg],
            nameNode: callee.property,
          })),
        ),
      };
    }

    if (obj.type === 'CallExpression') {
      const inner = extractStyleChain(obj, styleNames, sheetNames, bindings);
      if (!inner) return null;

      return {
        ...inner,
        methods: [...inner.methods, {
          name: prop,
          args: node.arguments as BabelTypes.Node[],
          nameNode: callee.property,
        }],
      };
    }
  }

  return null;
}
