import { getCssPropertyName } from '../atomic/property';
import { buildGlobalSheetRules } from '../css/globalSheet';
import { refreshDevStyleTags } from '../sheet/dev';
import { serializeOrderedRules, sheetLayerOrder } from '../sheet/ordering';
import type { SheetRule } from '../sheet/types';
import {
  configureTestRuntime,
  createCompiler,
  createDevSheet,
  createFakeDocument,
  createProdSheet,
  createRscStylePayload,
  createSheet,
  deepEqual,
  equal,
  getSheetRules,
  includes,
  notIncludes,
  parseRscStylePayload,
  style,
  test,
} from './setup';

function reversed<T>(items: readonly T[]): T[] {
  return items.map((_, index) => items[items.length - 1 - index]);
}

const priority = (weight: number): SheetRule['priority'] => [weight, 0, 0, 0, 0, 0, 0];
function assertOrder(css: string, selectors: string[]) {
  let position = -1;
  for (const selector of selectors) {
    const next = css.indexOf(selector + '{');
    if (next <= position) throw new Error(`expected ${selectors.join(' < ')} in ${css}`);
    position = next;
  }
}
function global(id: string, order: number, suffix = ''): SheetRule {
  return {
    key: id + suffix,
    css: '.' + id + suffix + '{color:red}',
    layer: false,
    sheet: true,
    globalSheet: { id, order },
  };
}

for (const mode of ['sort', 'layer', 'prod'] as const) {
  test(`whole global sheet order and stable discovery survive late inserts and HMR (${mode})`, () => {
    configureTestRuntime({
      dev: mode !== 'prod',
      priorityMode: mode === 'prod' ? 'layer' : mode,
      css: { layer: false },
    });
    const document = createFakeDocument();
    const sheet = (mode === 'prod' ? createProdSheet : createDevSheet)({
      document: document as never,
      tagName: 'ordering-test',
      sourcemap: false,
    });
    const read = () =>
      document.head.childNodes.map((tag: any) =>
        tag.textContent + (mode === 'prod' ? tag.sheet?.cssRules.join('\n') ?? '' : '')
      ).join('\n');
    try {
      sheet.insert(global('positive', 2));
      sheet.insert({ key: 'local', css: '.local{color:red}', layer: false, sheet: true, priority: priority(-10) });
      sheet.insert({ key: 'regular', css: '.regular{color:red}', layer: false, priority: priority(10) });
      sheet.insert(global('first', 0));
      sheet.flush();
      sheet.insert(global('second', 0));
      sheet.insert(global('negative', -3));
      sheet.insert(global('first', 0, 'More'));
      sheet.flush();
      assertOrder(read(), ['.negative', '.first', '.firstMore', '.second', '.regular', '.local', '.positive']);
      if (mode !== 'prod') {
        refreshDevStyleTags();
        assertOrder(read(), ['.negative', '.first', '.firstMore', '.second', '.regular', '.local', '.positive']);
      }
      sheet.replaceRules!('module', [global('hmr', -1)]);
      assertOrder(read(), ['.negative', '.hmr', '.first', '.second', '.regular', '.local', '.positive']);
      sheet.replaceRules!('module', [global('hmr', 3)]);
      assertOrder(read(), ['.negative', '.first', '.second', '.regular', '.local', '.positive', '.hmr']);
      sheet.replaceRules!('module', []);
      notIncludes(read(), '.hmr{');
    } finally {
      sheet.destroy?.();
      configureTestRuntime();
    }
  });
}

test('global sheet IDs distinguish calls and serialized transport keeps ordering metadata', () => {
  const a = buildGlobalSheetRules({ order: -2 }, [style.selector('body', { margin: 0 })]);
  const b = buildGlobalSheetRules({ order: 3 }, [style.selector('html', { margin: 0 })]);
  if (a[0].globalSheet.id === b[0].globalSheet.id) throw new Error('different global calls share an ID');
  deepEqual(
    parseRscStylePayload(createRscStylePayload(a)).map(({ globalSheet, sheet }) => ({ globalSheet, sheet })),
    a.map(({ globalSheet, sheet }) => ({ globalSheet, sheet })),
  );
});

test('local specificity defaults to one and accepts zero and repeated classes', () => {
  for (const specificity of [undefined, 0, 1, 2]) {
    const rule = getSheetRules(createSheet({ specificity }, [style.selector('.item', { color: 'red' })]))[0];
    const className = rule.key;
    includes(
      rule.css,
      (specificity === 0 ? `:where(.${className})` : `.${className}`.repeat(specificity ?? 1)) + ' .item{',
    );
  }
});

test('sheet layer resolution and managed important are shared by runtime, seeds, and extraction', () => {
  for (const enabled of [true, false]) {
    configureTestRuntime({ css: { layer: enabled, layerNamespace: 'app' } });
    try {
      for (const layer of [undefined, false, true, '.forms', 'vendor'] as const) {
        const expected = layer === true
          ? enabled ? 'app' : null
          : typeof layer === 'string'
          ? layer.startsWith('.') ? enabled ? 'app.forms' : 'forms' : layer
          : null;
        const rules = getSheetRules(createSheet({ layer }, [style.selector('.item', {
          color: style.important('red'),
          backgroundColor: style.important('blue', true),
        })]));
        const css = serializeOrderedRules(rules);
        if (expected) {
          includes(css, `${expected}.important`);
          includes(css, `@layer ${expected}.important {`);
          includes(css, `@layer ${expected} {`);
        } else notIncludes(css, '@layer');
        equal(rules.find((rule) => rule.css.includes('background-color'))?.importantNative, true);
        const compiler = createCompiler({ css: { layer: enabled, layerNamespace: 'app' } });
        const result = compiler.transform(
          `import { style } from '@fluentic/style';
          import { createSheet } from '@fluentic/style/css';
          export const sheet = createSheet(${JSON.stringify({ layer })}, [style.selector('.item', {
            color: style.important('red'), backgroundColor: style.important('blue', true),
          })]);`,
          '/tmp/ordering-important.ts',
        );
        if (!result) throw new Error('expected extraction');
        equal(result.css.join('\n'), css);
      }
    } finally {
      configureTestRuntime({ css: { layer: true, layerNamespace: 'css' } });
    }
  }
});

test('extraction orders whole globals by numeric order and discovery around regular and local styles', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `import { style } from '@fluentic/style';
    import { createSheet, createGlobalSheet } from '@fluentic/style/css';
    createGlobalSheet({ order: 3 }, [style.selector('.positive', { color: 'red' })]);
    export const local = createSheet([style.selector('.local', { color: style.weight('red', -10) })]);
    export const regular = style({ display: 'block' });
    createGlobalSheet([style.selector('.first', { color: 'red' }), style.selector('.firstMore', { color: 'red' })]);
    createGlobalSheet([style.selector('.second', { color: 'red' })]);
    createGlobalSheet({ order: -3 }, [style.selector('.negative', { color: 'red' })]);`,
    '/tmp/ordering-global.ts',
  );
  if (!result) throw new Error('expected extraction');
  const css = result.css.join('\n');
  assertOrder(css, ['.negative', '.first', '.firstMore', '.second', '.local', '.positive']);
  if (
    !(css.indexOf('.second{') < css.indexOf('display: block') && css.indexOf('display: block') < css.indexOf('.local{'))
  ) throw new Error(css);
  notIncludes(result.code, 'createGlobalSheet');
});

test('server seeds sort positive globals after regular styles and retain earlier global batches', async () => {
  const { addRscStyleRules, clearRscStyleStore, getRscStyleCss } = await import('../runtime/rsc/styleStore');
  const { renderGlobalRuleBatches, createGlobalSheet, resetGlobalSheetModule } = await import(
    '../runtime/rsc/globalSheet'
  );
  const { setBuildMeta } = await import('./setup');
  configureTestRuntime({ dev: true, css: { layer: false } });
  setBuildMeta({ dev: true, extract: false, hoist: false, rsc: true, css: null });
  const owner = '/tmp/seed-ordering.ts';
  try {
    addRscStyleRules([{ key: 'regular-seed', css: '.regularSeed{color:red}', layer: false }]);
    (createGlobalSheet as (...args: unknown[]) => void)({ order: 2 }, [
      style.selector('.positiveSeed', { color: 'blue' }),
    ], {
      $$debug: true,
      globalModule: owner,
      loc: [1, 1],
      label: ['', '', ''],
      sourceUrl: owner,
    });
    const seed = renderGlobalRuleBatches([{
      owner: '/tmp/negative.ts',
      revision: '1',
      rules: [global('negativeSeed', -1)],
    }]);
    const css = (seed!.props as any).children[1].props.dangerouslySetInnerHTML.__html;
    assertOrder(css, ['.negativeSeed', '.regularSeed', '.positiveSeed']);
    includes(getRscStyleCss(), '.regularSeed{');
  } finally {
    resetGlobalSheetModule(owner);
    clearRscStyleStore();
    setBuildMeta({ dev: false, extract: false, hoist: false, rsc: false, css: null });
    configureTestRuntime();
  }
});

for (const mode of ['sort', 'layer'] as const) {
  for (const layer of ['style', false, { name: 'vendor' }] as const) {
    for (const globalGroup of [false, true]) {
      test(`late priorities preserve existing tags and maps (${mode}, ${JSON.stringify(layer)}, global=${globalGroup})`, () => {
        configureTestRuntime({ dev: true, priorityMode: mode, css: { layer: true } });
        const document = createFakeDocument();
        const sheet = createDevSheet({ document: document as never, sourcemap: true, maxRules: 2 });
        const rule = (name: string, weight: number): SheetRule => ({
          key: name,
          css: '.' + name + '{color:red}',
          priority: priority(weight),
          layer,
          sheet: globalGroup,
          globalSheet: globalGroup ? { id: 'incremental', order: -1 } : undefined,
          callsite: { filePath: '/src/incremental.ts', line: weight + 20, column: 1 },
        });
        try {
          sheet.insert({ key: 'reset', css: '.reset{margin:0}', sheet: true, layer: { name: 'reset' } });
          sheet.insert(rule('high', 10));
          sheet.flush();
          const originalTags = [...document.head.childNodes];
          const high = originalTags.find((tag) => tag.textContent.includes('.high{'));
          const originalHigh = high.textContent;
          let removals = 0;
          const remove = document.head.removeChild.bind(document.head);
          document.head.removeChild = (node: any) => {
            removals++;
            return remove(node);
          };
          for (let i = 0; i < 7; i++) {
            sheet.insert(rule('low' + i, i % 2));
            sheet.flush();
          }
          equal(removals, 0);
          for (const tag of originalTags) equal(tag.parentNode, document.head);
          equal(high.textContent, originalHigh);
          const css = document.head.textContent;
          assertOrder(css, ['.low0', '.low2', '.low4', '.low6', '.low1', '.low3', '.low5', '.high']);
          const tags = [...document.head.childNodes];
          for (let i = 0; i < 7; i++) {
            sheet.insert(rule('low' + i, i % 2));
            sheet.flush();
          }
          equal(document.head.textContent, css);
          equal(document.head.childNodes.length, tags.length);
          tags.forEach((tag, index) => equal(document.head.childNodes[index], tag));
        } finally {
          sheet.destroy?.();
          configureTestRuntime();
        }
      });
    }
  }
}

test('serialization groups adjacent layers without crossing intervening rules', () => {
  const rules = [
    { css: '.a{color:red}', layer: { name: 'global' } },
    { css: '.b{color:blue}', layer: { name: 'global' } },
    { css: '.c{color:green}', layer: { name: 'vendor' } },
    { css: '.d{color:black}', layer: { name: 'global' } },
  ];
  const css = serializeOrderedRules(rules, { layer: true, layers: [], layerNamespace: 'css' });
  includes(css, '@layer global {.a{color:red}\n.b{color:blue}}');
  includes(css, '@layer vendor {.c{color:green}}\n@layer global {.d{color:black}}');
  equal(css.match(/@layer global \{/g)?.length, 2);
  assertOrder(css, ['.a', '.b', '.c', '.d']);
});

test('layer preamble declares roots and nested priorities once in configured order', () => {
  equal(
    sheetLayerOrder(['reset', 'global', 'css'], { layer: true, layers: ['reset', 'global', '$layer'] }),
    '@layer reset, reset.important, global, global.important, css, css.important;',
  );
  equal(
    sheetLayerOrder(['css.forms.controls', 'css.forms', 'css'], { layer: true, layers: ['$layer'] }),
    '@layer css, css.important, css.forms, css.forms.important, css.forms.controls, css.forms.controls.important;',
  );
  equal(sheetLayerOrder([], { layer: true, layers: [] }), '');
});

for (const edge of ['Top', 'Right', 'Bottom', 'Left', 'BlockStart', 'BlockEnd', 'InlineStart', 'InlineEnd']) {
  for (const component of ['Color', 'Style', 'Width']) {
    test(`border ${edge} ${component} precedence is independent of discovery order`, () => {
      const componentValue = component === 'Color' ? 'red' : component === 'Style' ? 'dashed' : '2px';
      const axis = edge.startsWith('Block') ? 'Block' : edge.startsWith('Inline') ? 'Inline' : '';
      for (const prefix of new Set(['', axis])) {
        const entries = [
          ['border', '3px dotted blue'],
          ['border' + edge, '1px solid'],
          ['border' + prefix + component, componentValue],
          ['border' + edge + component, componentValue],
        ];
        for (const reverse of [false, true]) {
          const rules = getSheetRules(style(Object.fromEntries(reverse ? reversed(entries) : entries)));
          for (const mode of ['sort', 'layer'] as const) {
            const css = serializeOrderedRules(rules, undefined, mode);
            let position = -1;
            for (const [property] of entries) {
              const next = css.indexOf(getCssPropertyName(property) + ':');
              if (next <= position) throw new Error(`incorrect border precedence: ${css}`);
              position = next;
            }
          }
        }
      }
    });
  }
}

test('compiler orders token border color after edge shorthand and before edge color', () => {
  for (const reverse of [false, true]) {
    const entries = [
      'border: "3px dotted blue"',
      'borderTop: "1px solid"',
      'borderColor: color("#e8eaf0 | border")',
      'borderTopColor: "red"',
    ];
    const result = createCompiler({ layer: false }).transform(
      `
      import { createValues, style } from '@fluentic/style';
      const color = createValues(['#e8eaf0 | border']);
      export const card = style({ ${(reverse ? reversed(entries) : entries).join(',')} });
    `,
      '/tmp/border-precedence.ts',
    );
    if (!result) throw new Error('expected extraction');
    const css = result.css.join('\n');
    includes(css, 'border-color: var(');
    const positions = ['border:', 'border-top:', 'border-color:', 'border-top-color:'].map((key) => css.indexOf(key));
    if (positions.some((position, index) => position < 0 || (index > 0 && position <= positions[index - 1]))) {
      throw new Error(`incorrect extracted border precedence: ${css}`);
    }
  }
});

test('extraction refines nested shorthands even when the most specific declaration is discovered first', () => {
  for (
    const properties of [
      ['all', 'display'],
      ['gridArea', 'gridColumn', 'gridColumnStart'],
      ['border', 'borderInline', 'borderInlineStart', 'borderWidth', 'borderInlineWidth', 'borderInlineStartWidth'],
      ['mask', 'WebkitMaskPosition', 'WebkitMaskPositionX'],
      ['whiteSpace', 'textWrapMode'],
      ['caret', 'caretColor'],
      ['marker', 'markerEnd'],
      ['positionTry', 'positionTryOrder'],
      ['cornerShape', 'cornerTopShape', 'cornerTopLeftShape'],
    ]
  ) {
    const declarations = reversed(properties).map((property) => property + ': "initial"').join(', ');
    const result = createCompiler({ layer: false }).transform(
      `import { style } from '@fluentic/style'; export const example = style({ ${declarations} });`,
      '/tmp/shorthand-order.ts',
    );
    if (!result) throw new Error('expected extraction');
    const css = result.css.join('\n');
    let previous = -1;
    for (const property of properties) {
      const position = css.indexOf(getCssPropertyName(property) + ':');
      if (position <= previous) throw new Error(`expected ${properties.join(' < ')} in ${css}`);
      previous = position;
    }
  }
});
