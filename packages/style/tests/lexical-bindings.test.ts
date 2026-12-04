import { deepStrictEqual, equal, ok, throws } from 'node:assert/strict';
import * as extracted from '../builder/extract';
import { getExtractedTokenBoundData } from '../builder/extract/withTokens';
import { CompilerRuntimeMode, createCompiler } from '../compiler';
import { getClassName } from '../runtime/extract/getClassName';
import type { StyleProp } from '../runtime/types';
import { test } from './setup';

function compile(code: string, hoist: boolean) {
  const compiler = createCompiler({
    projectDir: '/app',
    cacheDir: '/tmp/fluentic-lexical-bindings',
    runtimeMode: CompilerRuntimeMode.Prod,
  }, { hoist, cache: { persistent: false }, css: { layer: false } });
  const result = compiler.compileExtract({ code, filePath: '/app/lexical.ts', sourcemap: null });
  ok(result);
  return result;
}

function execute(code: string) {
  const body = code.replace(/^import .*;$/gm, '').replace(/export function /g, 'function ');
  return new Function(...Object.keys(extracted), body + '\nreturn run;')(...Object.values(extracted));
}

function values(input: StyleProp) {
  return Object.values(getClassName(input).style ?? {});
}

for (const hoist of [true, false]) {
  test(`lexical bindings preserve loop-local and callback identities (hoist=${hoist})`, () => {
    for (const parameter of ['record', 'item']) {
      const result = compile(
        `
        import { style } from '@fluentic/style';
        export function run(rows, colors) {
          const records = new Map();
          for (const row of rows) {
            const key = row.id;
            const record = { color: colors.get(key) ?? 'gray' };
            records.set(key, record);
          }
          return [...records.values()].map(${parameter} => style({ background: ${parameter}.color }));
        }
      `,
        hoist,
      );
      ok(result.code.includes(`${parameter}.color`));
      const run = execute(result.code);
      deepStrictEqual(run([], new Map()), []);
      const styles = run([{ id: 'one' }, { id: 'two' }], new Map([['one', 'blue']]));
      deepStrictEqual(styles.map(values), [['blue'], ['gray']]);
      if (hoist) {
        equal(getExtractedTokenBoundData(styles[0]).data, getExtractedTokenBoundData(styles[1]).data);
      }
    }
  });

  test(`unsupported local bindings block unrelated initializers (hoist=${hoist})`, () => {
    const bodies = [
      `return ((record) => style({ color: record.color }))(input);`,
      `return ((record = input) => style({ color: record.color }))();`,
      `return ((...record) => style({ color: record[0].color }))(input);`,
      `return (({ record }) => style({ color: record.color }))({ record: input });`,
      `return (([record]) => style({ color: record.color }))([input]);`,
      `try { throw input; } catch (record) { return style({ color: record.color }); }`,
      `{ const { record } = { record: input }; return style({ color: record.color }); }`,
      `{ var record; record = input; return style({ color: record.color }); }`,
      `let record = { color: 'red' }; record = input; return style({ color: record.color });`,
    ];
    for (const body of bodies) {
      const result = compile(
        `
        import { style } from '@fluentic/style';
        const record = { color: 'red' };
        export function run(input) { ${body} }
      `,
        hoist,
      );
      deepStrictEqual(values(execute(result.code)({ color: 'blue' })), ['blue']);
      ok(!result.rules.some((rule) => rule.css.includes('color: red')));
    }
  });

  test(`static styles still share a hoisted template (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      export function run() { return style({ color: 'blue' }); }
    `,
      hoist,
    );
    const run = execute(result.code);
    equal(run() === run(), hoist);
    ok(result.rules.some((rule) => rule.css.includes('color: blue')));
  });

  test(`static bindings survive sibling scopes and declaration snapshots (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      const gap = 8;
      const padding = gap;
      function first() { const gap = 16; return style({ margin: gap }); }
      export function run() {
        { const gap = 24; style({ margin: gap }); }
        return style({ padding, margin: gap });
      }
    `,
      hoist,
    );
    const css = result.rules.map((rule) => rule.css).join('\n');
    for (const declaration of ['margin: 16px', 'margin: 24px', 'padding: 8px', 'margin: 8px']) {
      ok(css.includes(declaration), declaration);
    }
    equal(css.includes('var('), false);
    execute(result.code)();
  });

  test(`runtime object properties retain their original evaluation (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      export function run(read) {
        const color = read();
        const palette = { color, background: read() };
        return ((color) => style({ color: palette.color, background: palette.background }))('wrong');
      }
    `,
      hoist,
    );
    let calls = 0;
    const resultStyle = execute(result.code)(() => {
      calls++;
      return 'blue';
    });
    deepStrictEqual(values(resultStyle), ['blue', 'blue']);
    equal(calls, 2);
  });

  test(`hoisting retains changing module values at each call (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      let color = 'red';
      function render() { return style({ color }); }
      export function run(next) { color = next; return render(); }
    `,
      hoist,
    );
    const run = execute(result.code);
    deepStrictEqual(values(run('blue')), ['blue']);
    deepStrictEqual(values(run('green')), ['green']);
  });

  test(`hoisting supports calls during module initialization (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      const color = ['blue'].join(''), initial = render();
      function render() { return style({ color }); }
      export function run() { return initial; }
    `,
      hoist,
    );
    deepStrictEqual(values(execute(result.code)()), ['blue']);
  });

  test(`independent hoisted templates remain available to early calls (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      const initial = early();
      const color = ['blue'].join('');
      function later(input) { return style({ color, background: input }); }
      function early() { return style({ color: 'red' }); }
      export function run(input) { return { initial, result: later(input) }; }
    `,
      hoist,
    );
    const run = execute(result.code);
    const first = run('green');
    ok(getClassName(first.initial).className);
    deepStrictEqual(values(first.result).sort(), ['blue', 'green']);
    deepStrictEqual(values(run('yellow').result).sort(), ['blue', 'yellow']);
  });

  test(`hoisting keeps getters and coercion at the call site (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      let calls = 0;
      const palette = { get color() { calls++; return 'blue'; } };
      export function run() {
        const before = calls;
        const result = style({ color: palette.color });
        return { before, calls, result };
      }
    `,
      hoist,
    );
    const run = execute(result.code);
    const first = run();
    equal(first.before, 0);
    equal(first.calls, 1);
    deepStrictEqual(values(first.result), ['blue']);
    equal(run().calls, 2);
  });

  test(`hoisting keeps implicit coercion at each call (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      let calls = 0;
      const color = { toString() { calls++; return 'blue'; } };
      export function run() {
        const before = calls;
        const result = style({ color: '' + color });
        return { before, calls, result };
      }
    `,
      hoist,
    );
    const run = execute(result.code);
    const first = run();
    equal(first.before, 0);
    equal(first.calls, 1);
    deepStrictEqual(values(first.result), ['blue']);
    equal(run().calls, 2);
  });

  test(`hoisting preserves top-level dependency values in merged styles (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      const density = [8].pop();
      const base = style({ gap: density, padding: density * 2 });
      export function run(color) { return style({ color }).merge(base); }
    `,
      hoist,
    );
    const run = execute(result.code);
    deepStrictEqual(values(run('blue')).sort(), ['16px', '8px', 'blue']);
    deepStrictEqual(values(run('green')).sort(), ['16px', '8px', 'green']);
  });

  test(`hoisting preserves loop closures and independent calls (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      export function run(colors) {
        const renders = [];
        for (const color of colors) renders.push(() => style({ color }));
        return renders.map(render => render());
      }
    `,
      hoist,
    );
    const run = execute(result.code);
    deepStrictEqual(run(['red', 'blue']).map(values), [['red'], ['blue']]);
    deepStrictEqual(run(['green']).map(values), [['green']]);
  });

  test(`hoisting preserves this, arguments, and evaluation order (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      export function run(read) {
        return style({ color: this.color, background: arguments[0]('background'), borderColor: read('border') });
      }
    `,
      hoist,
    );
    const seen: string[] = [];
    const resultStyle = execute(result.code).call({ color: 'red' }, (name: string) => {
      seen.push(name);
      return name === 'background' ? 'blue' : 'green';
    });
    deepStrictEqual(seen, ['background', 'border']);
    deepStrictEqual(values(resultStyle).sort(), ['blue', 'green', 'red']);
  });

  test(`hoisting preserves asynchronous runtime values (hoist=${hoist})`, async () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      async function render(read) { return style({ color: await read() }); }
      export function run(read) { return render(read); }
    `,
      hoist,
    );
    deepStrictEqual(values(await execute(result.code)(async () => 'blue')), ['blue']);
  });

  test(`hoisting preserves generator evaluation (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      function* render() { return style({ color: yield 'ready' }); }
      export function run() { return render(); }
    `,
      hoist,
    );
    const iterator = execute(result.code)();
    deepStrictEqual(iterator.next(), { done: false, value: 'ready' });
    const resultStyle = iterator.next('blue');
    equal(resultStyle.done, true);
    deepStrictEqual(values(resultStyle.value), ['blue']);
  });

  test(`enum values remain scoped to their declarations (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      enum Color { Main = 'red' }
      function first() { enum Color { Main = 'blue' }; return style({ color: Color.Main }); }
      function second() { return style({ color: Color.Main }); }
      function third(Color) { return style({ color: Color.Main }); }
    `,
      hoist,
    );
    const css = result.rules.map((rule) => rule.css).join('\n');
    ok(css.includes('color: blue'));
    ok(css.includes('color: red'));
    ok(result.code.includes('Color.Main'));
  });

  test(`pending enums block outer enum values (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      enum Color { Main = 'red' }
      export function run() {
        const result = style({ color: Color.Main });
        enum Color { Main = 'blue' }
        return result;
      }
    `,
      hoist,
    );
    ok(result.code.includes('Color.Main'));
    ok(result.rules.some((rule) => rule.css.includes('color: var(')));
    ok(!result.rules.some((rule) => rule.css.includes('color: red')));
  });

  test(`pending declarations do not fall back to outer bindings (hoist=${hoist})`, () => {
    const result = compile(
      `
      import { style } from '@fluentic/style';
      const record = { color: 'red' };
      export function run() {
        const result = style({ color: record.color });
        const record = { color: 'blue' };
        return result;
      }
    `,
      hoist,
    );
    throws(() => execute(result.code)(), ReferenceError);
  });

  test(`shadowed helper imports remain ordinary calls (hoist=${hoist})`, () => {
    for (const name of ['style', 'createToken', 'createTheme']) {
      const result = compile(
        `
        import { ${name} } from '@fluentic/style';
        export function run(${name}) { return ${name}({ color: 'blue' }); }
      `,
        hoist,
      );
      deepStrictEqual(execute(result.code)((arg: unknown) => arg), { color: 'blue' });
      equal(result.rules.length, 0);
    }
  });
}
