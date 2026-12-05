import { deepStrictEqual, equal, ok, throws } from 'node:assert/strict';
import { BabelCore } from '../compiler/transform/utils/babel';
import { createCompiler, injectStyleDebugData, test, testDir } from './setup';

function arities(code: string, name: string) {
  const ast = BabelCore.parseSync(code, { sourceType: 'module', parserOpts: { plugins: ['typescript', 'jsx'] } });
  ok(ast);
  const result: number[] = [];
  BabelCore.traverse(ast, {
    CallExpression(path) {
      const callee = path.node.callee;
      const called = callee.type === 'Identifier'
        ? callee.name
        : callee.type === 'MemberExpression' && callee.property.type === 'Identifier'
        ? callee.property.name
        : '';
      if (called === name) result.push(path.node.arguments.length);
    },
  });
  return result;
}

function transform(code: string, debug: boolean) {
  if (debug) return injectStyleDebugData(code, testDir + '/classification.tsx').code;
  const result = createCompiler().transform(code, testDir + '/classification.tsx');
  ok(result);
  return result.code;
}

for (const debug of [true, false]) {
  test(`unrelated calls retain their arguments in every style context (debug=${debug})`, () => {
    const source = `
      import { style } from '@fluentic/style';
      import { t, unknown } from 'unrelated-package';
      const actual = style({ color: 'red' });
      export const direct = t.jsx('direct');
      const later = t.jsx('later'); export { later };
      export const nested = { value: unknown('nested') };
      export const Component = () => <label css={actual}>{t.jsx('component')}</label>;
      const scoped = unknown('binding');
      const alias = scoped;
      const theme = style.scope([unknown('scope'), alias]);
      const nestedValue = style({ width: unknown('property') });
      const method = style({ color: 'red' }).unrelated('method');
      const prototypeMethod = style({ color: 'red' }).toString();
      const utility = style.weight(10, 2);
      const important = style.important(10, true);
    `;
    const result = transform(source, debug);
    for (const name of ['jsx', 'unknown', 'unrelated', 'toString', 'weight', 'important']) {
      deepStrictEqual(arities(result, name), arities(source, name));
    }
  });

  test(`shadowed Fluentic imports never receive compiler arguments (debug=${debug})`, () => {
    const source = `
      import { style, createTheme, createToken, createTokens, createValues, createKeyframes } from '@fluentic/style';
      import { createGlobalSheet } from '@fluentic/style/css';
      const actual = style({ color: 'red' });
      export function run(style, createTheme, createToken, createTokens, createValues, createKeyframes, createGlobalSheet) {
        const token = createToken('value');
        const tokens = createTokens({ color: 'red' });
        const values = createValues(['small']);
        const frames = createKeyframes({ from: { opacity: 0 } });
        const theme = createTheme([]);
        createGlobalSheet([]);
        return style({ color: 'blue' });
      }
      export const arrow = (style) => style('arrow');
      export function block() { const style = other; return style('block'); }
    `;
    const result = transform(source, debug);
    for (
      const name of [
        'createTheme',
        'createToken',
        'createTokens',
        'createValues',
        'createKeyframes',
        'createGlobalSheet',
      ]
    ) {
      deepStrictEqual(arities(result, name), [1], name);
    }
    deepStrictEqual(arities(result, 'style').slice(debug ? 1 : 0), [1, 1, 1]);
  });
}

test('debug classifies actual slots and token providers without a style import in the consumer', () => {
  const source = `
    import { buttonBaseStyles, themeColor, selectorTarget, tones } from './fixtures/debug-scope-items';
    export const override = buttonBaseStyles.container({ color: dynamicColor }).hover({ color: 'blue' });
    export const provider = themeColor(dynamicColor);
    export const unrelated = buttonBaseStyles.missing('untouched');
    export const selected = selectorTarget({ color: dynamicColor }).hover({ color: 'blue' });
    const value = tones('red');
    const provided = tones('red', dynamicColor);
    const directSelector = selectorTarget.focus({ color: dynamicColor });
  `;
  const result = transform(source, true);
  deepStrictEqual(arities(result, 'container'), [2]);
  deepStrictEqual(arities(result, 'hover'), [2, 2]);
  deepStrictEqual(arities(result, 'selectorTarget'), [2]);
  deepStrictEqual(arities(result, 'tones'), [1, 3]);
  deepStrictEqual(arities(result, 'focus'), [2]);
  deepStrictEqual(arities(result, 'themeColor'), [2]);
  deepStrictEqual(arities(result, 'missing'), [1]);
});

test('extraction does not accept forged slot references or arbitrary slot members', () => {
  for (
    const target of [
      `const fake = { slotId: 'forged' };`,
      `const fake = { ok: false, reason: 'slot-ref', filePath: 'fake', slotId: 'forged' };`,
    ]
  ) {
    const source = `
      import { style } from '@fluentic/style';
      ${target}
      const theme = style.scope([fake({ color: 'red' })]);
    `;
    const result = createCompiler().transform(source, testDir + '/classification.ts');
    ok(result);
    deepStrictEqual(arities(result.code, 'fake'), [1]);
    equal(result.css.join('').includes('color: red'), false);
  }
});

test('extraction does not mistake a member of an imported slot for the slot itself', () => {
  const result = createCompiler().transform(
    `
    import { style } from '@fluentic/style';
    import { standaloneSlot } from './fixtures/debug-scope-items';
    const theme = style.scope([standaloneSlot.unrelated({ color: 'red' })]);
  `,
    testDir + '/classification.ts',
  );
  ok(result);
  deepStrictEqual(arities(result.code, 'unrelated'), [1]);
  equal(result.css.join('').includes('color: red'), false);
});

for (const debug of [true, false]) {
  test(`failed expressions cannot inherit a slot operand's identity (debug=${debug})`, () => {
    for (
      const expression of [
        'lookup[standaloneSlot]',
        '(standaloneSlot + 0)',
        '(!standaloneSlot)',
        '[standaloneSlot]',
        '({ item: standaloneSlot })',
        'createToken(standaloneSlot)',
      ]
    ) {
      const source = `
        import { style, createToken } from '@fluentic/style';
        import { standaloneSlot } from './fixtures/debug-scope-items';
        const theme = style.scope([(${expression})({ color: 'red' })]);
      `;
      if (!debug && expression === 'createToken(standaloneSlot)') {
        throws(() => transform(source, debug), /Cannot extract createToken/);
        continue;
      }
      const result = transform(source, debug);
      deepStrictEqual(arities(result, 'scope'), [1], expression);
      equal(result.includes('$$debug'), false, expression);
      equal(result.includes('createExtractedScope'), false, expression);
    }
  });
}

for (const debug of [true, false]) {
  test(`object initializers cannot inherit a slot reference from an invalid spread or key (debug=${debug})`, () => {
    for (const initializer of ['{ ...standaloneSlot }', '{ [standaloneSlot]: 1 }']) {
      const source = `
        import { style } from '@fluentic/style';
        import { standaloneSlot } from './fixtures/debug-scope-items';
        const target = ${initializer};
        const theme = style.scope([target({ color: 'red' })]);
      `;
      const result = transform(source, debug);
      deepStrictEqual(arities(result, 'target'), [1]);
      equal(result.includes('createExtractedScope'), false);
    }
  });
}
