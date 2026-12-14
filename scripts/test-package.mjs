import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'fluentic-package-')));
function run(command, args, cwd = temp) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: { ...process.env, CI: 'true' } });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${result.status})`);
}
try {
  run('pnpm', ['--filter', '@fluentic/style', 'pack', '--pack-destination', temp], root);
  const tarball = readdirSync(temp).find((file) => file.endsWith('.tgz'));
  assert(tarball, 'pack must create a tarball');
  writeFileSync(
    join(temp, 'package.json'),
    JSON.stringify(
      {
        private: true,
        packageManager: 'pnpm@10.17.1',
        type: 'module',
        dependencies: {
          '@fluentic/style': `file:${join(temp, tarball)}`,
          typescript: '5.9.3',
          'typescript-native': 'npm:typescript@7.0.2',
          '@types/node': '25.9.1',
          '@types/react': '19.2.14',
          '@types/react-dom': '19.2.3',
          react: '19.2.0',
          'react-dom': '19.2.0',
          preact: '10.29.7',
          'solid-js': '1.9.14',
          vite: '8.0.16',
          '@vitejs/plugin-react': '6.0.2',
          '@preact/preset-vite': '2.10.6',
          'vite-plugin-solid': '2.11.12',
          webpack: '5.107.2',
          '@parcel/plugin': '2.16.4',
          next: '16.2.9',
        },
      },
      null,
      2,
    ),
  );
  run('pnpm', ['install', '--ignore-workspace', '--no-frozen-lockfile']);
  const require = createRequire(join(temp, 'package.json'));
  const ts = require('typescript');
  const packageRoot = join(temp, 'node_modules/@fluentic/style');
  const binding = realpathSync(join(packageRoot, 'dist/types/builder/types/binding.ts'));
  function checkTypeFiles(files) {
    const sources = files.filter((file) => file.includes('/@fluentic/style/') && !file.endsWith('.d.ts'));
    assert.deepEqual(
      sources.map((file) => realpathSync(file)),
      [binding],
      'Only the editor binding may load as source',
    );
  }
  const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  const checkTargets = (entry) => {
    for (const target of Object.values(entry)) {
      if (typeof target === 'string') assert(existsSync(join(packageRoot, target)), `Missing export: ${target}`);
      else if (target) checkTargets(target);
    }
  };
  checkTargets(pkg.exports);
  const imports = [];
  for (const [key, entry] of Object.entries(pkg.exports)) {
    if (!entry.types) continue;
    assert(entry.types.endsWith('.d.ts'), `Source type export: ${key}`);
    const name = key === '.' ? pkg.name : pkg.name + key.slice(1);
    imports.push(
      key.startsWith('./types/') ? `import '${name}';` : `import type * as Export${imports.length} from '${name}';`,
    );
  }
  // Compile the editor playground against the isolated tarball in every resolution mode.
  const playground = join(temp, 'public-api');
  cpSync(join(root, 'examples/public-api/src'), playground, { recursive: true });
  const samples = readdirSync(playground).filter((name) => name.endsWith('.ts')).map((name) => join(playground, name));
  const files = [join(temp, 'exports.ts'), join(temp, 'consumer.tsx'), ...samples];
  writeFileSync(
    join(temp, 'consumer.tsx'),
    `
import { style, styleTransform, classNameTransform, type CSSPropertiesRaw } from '@fluentic/style';
import { css } from './public-api/style.js';
import { valueProp } from './public-api/values.js';
import { createElement as pluginCreateElement } from '@fluentic/style/plugin/jsx';
import { createElement as runtimeCreateElement } from '@fluentic/style/jsx';
import { plugin } from '@fluentic/style/plugin/vite';
import { createSheet } from '@fluentic/style/css';
const reset = createSheet({ layer: 'reset' }, [style.selector('&', { margin: 0 })]);
const relative = createSheet({ layer: '.reset' }, [style.selector('*', { boxSizing: 'border-box' })]);
const curried = createSheet({ layer: true }, [style.selector('h1')({ fontSize: '1.5rem' })]);
const scopedReset = <div css={reset}><section css={relative}><h1 css={curried} /></section></div>;
// @ts-expect-error Sheet layers accept booleans and strings, not numbers.
createSheet({ layer: 1 }, []);
// Transformer outputs follow upstream csstype, retaining Fluentic numeric lengths.
const raw: CSSPropertiesRaw = { padding: 4, color: '-moz-initial' };
styleTransform<{ compact: boolean }>({
  transform: () => raw,
});
classNameTransform({ transform: () => ({ margin: 8, color: '-moz-initial' }) });
// @ts-expect-error Known CSS property values remain checked.
styleTransform({ transform: () => ({ display: true }) });
const element = <div css={valueProp}>Packed consumer</div>;
const spreadProps = { key: 'spread', css };
const fallback = <div {...spreadProps} key="explicit">Fallback</div>;
pluginCreateElement('div', null, fallback);
runtimeCreateElement('div', null, fallback);
const vitePlugin = plugin({ cache: { persistent: true, dynamicConfig: true, version: 'ci-1', location: '.cache/fluentic' } });
plugin({ cache: { version: 2 } });
// @ts-expect-error Cache location is a path, not a boolean.
plugin({ cache: { location: true } });
// @ts-expect-error The old persistence option has been removed.
plugin({ persistentCache: false });
// @ts-expect-error The old cache directory option has been removed.
plugin({ cacheDir: '.cache/old' });
// @ts-expect-error A nonexistent API must still be rejected.
style.notARealMethod();
export { element, scopedReset, vitePlugin };
`,
  );
  for (
    const [module, moduleResolution] of [
      [ts.ModuleKind.ESNext, ts.ModuleResolutionKind.Bundler],
      [ts.ModuleKind.Node16, ts.ModuleResolutionKind.Node16],
      [ts.ModuleKind.NodeNext, ts.ModuleResolutionKind.NodeNext],
    ]
  ) {
    // Next.js supports bundler resolution; its own declarations fail Node16/NodeNext.
    writeFileSync(
      join(temp, 'exports.ts'),
      imports.filter((line) => moduleResolution === ts.ModuleResolutionKind.Bundler || !line.includes('/plugin/nextjs'))
        .join('\n'),
    );
    const program = ts.createProgram(files, {
      module,
      moduleResolution,
      target: ts.ScriptTarget.ES2020,
      lib: ['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: false,
      noEmit: true,
      jsx: ts.JsxEmit.ReactJSX,
      jsxImportSource: '@fluentic/style/plugin/jsx',
      esModuleInterop: true,
      types: ['node', 'react'],
      typeRoots: [join(temp, 'node_modules/@types')],
    });
    const errors = ts.getPreEmitDiagnostics(program);
    if (errors.length) {
      throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, {
        getCurrentDirectory: () => temp,
        getCanonicalFileName: (name) => name,
        getNewLine: () => '\n',
      }));
    }
    if (moduleResolution === ts.ModuleResolutionKind.Bundler) {
      const editor = ts.createLanguageService({
        ...ts.sys,
        getCurrentDirectory: () => temp,
        getCompilationSettings: () => program.getCompilerOptions(),
        getScriptFileNames: () => samples,
        getScriptVersion: () => '1',
        getScriptSnapshot(file) {
          const source = ts.sys.readFile(file);
          return source === undefined ? undefined : ts.ScriptSnapshot.fromString(source);
        },
        getDefaultLibFileName: ts.getDefaultLibFilePath,
      });
      function completions(file, prefix) {
        const path = join(playground, file);
        const index = readFileSync(path, 'utf8').indexOf(prefix);
        assert(index >= 0, 'Missing completion example: ' + prefix);
        const result = editor.getCompletionsAtPosition(path, index + prefix.length, {});
        assert(result, 'Missing completions for ' + prefix);
        return result.entries.map((entry) => entry.name).sort();
      }
      assert.deepEqual(completions('classname.ts', "panel.slot('"), ['compact', 'ring', 'row']);
      assert.deepEqual(completions('classname.ts', ".state('"), ['closed', 'open']);
      assert(completions('composition.ts', "mergedSlot('").includes('p-18'));
      editor.dispose();
    }
    // Each factory captures its own selectors without printing them in chained result types.
    const checker = program.getTypeChecker();
    const declarations = files.flatMap((file) => program.getSourceFile(file).statements.filter(ts.isVariableStatement))
      .flatMap((statement) => statement.declarationList.declarations);
    function findDeclaration(name) {
      const matches = declarations.filter((item) => item.name.getText() === name);
      assert.equal(matches.length, 1, 'Expected one playground declaration for ' + name);
      return matches[0];
    }
    function display(name) {
      const declaration = findDeclaration(name);
      return checker.typeToString(
        checker.getTypeAtLocation(declaration.name),
        undefined,
        ts.TypeFormatFlags.NoTruncation,
      );
    }
    for (const name of ['presetFactory', 'customFactory', 'objectFactory']) {
      assert.equal(display(name), 'StyleFn');
    }
    for (const name of ['customClassFactory', 'classFactory']) {
      assert.equal(display(name), 'ClassNameFn');
    }
    assert.equal(display('css'), 'Style');
    assert.equal(display('hoveredStyle'), display('css'));
    assert.equal(display('slot'), 'Slot');
    assert.equal(display('hoveredSlot'), display('slot'));
    assert.equal(display('override'), 'SlotOverride');
    assert.equal(display('hoveredOverride'), display('override'));
    assert.equal(display('scope'), 'Scope');
    assert.equal(display('inferredTarget'), 'ScopeTarget');
    assert.equal(display('reset'), 'Sheet');
    assert.equal(display('hoveredScope'), display('scope'));
    assert.equal(display('directScope'), display('scope'));
    assert.equal(display('selector'), 'StyleSelector');
    assert.equal(display('selectorOverride'), 'SelectorOverride');
    for (const name of ['curriedOverride', 'hoveredSelector', 'hoveredSelectorOverride', 'repeatedOverride']) {
      assert.equal(display(name), display('selectorOverride'));
    }
    assert.equal(display('presetStyle'), display('css'));
    assert.equal(display('presetSlot'), display('slot'));
    assert.equal(display('presetOverride'), display('override'));
    assert.equal(display('presetScope'), display('scope'));
    assert.equal(display('presetSelector'), display('selector'));
    assert.equal(display('presetSelectorOverride'), display('selectorOverride'));
    for (const prefix of ['extended', 'custom']) {
      assert.equal(display(prefix + 'Style'), display('css'));
      assert.equal(display(prefix + 'Slot'), display('slot'));
      assert.equal(display(prefix + 'Scope'), display('scope'));
      assert.equal(display(prefix + 'Selector'), display('selectorOverride'));
    }
    assert.equal(display('defaults'), 'TailwindStyleConfig');
    assert.equal(display('themeConfig'), 'TailwindStyleConfig');
    assert.equal(display('twTransform'), 'StyleTransform<TailwindStyle>');
    assert.equal(display('extendedTransform'), 'StyleTransform<TailwindExtendedStyle>');
    assert.equal(display('card'), 'Style');
    assert.equal(display('inferredCard'), 'Style');
    assert.equal(display('cardSlot'), 'Slot');
    assert.equal(display('mergedPanel'), 'Slot');
    assert.equal(display('scopedPanel'), 'Scope');
    assert.equal(display('objectResult'), 'Style');
    assert.equal(display('explicitCard'), 'Style');
    assert.equal(display('classSlot'), 'Slot');
    assert.equal(display('mergedSlot'), 'Slot');
    assert.equal(display('classOverride'), 'SlotOverride');
    assert.equal(display('classScope'), 'Scope');
    assert.equal(display('classScopeTarget'), 'ScopeTarget');
    assert.equal(display('classSelector'), 'StyleSelector');
    assert.equal(display('classRule'), 'SelectorOverride');
    assert.equal(display('classSheet'), 'Sheet');
    // Inspect the selected call signature, which editors show when hovering a call.
    for (const name of ['utility', 'chainedUtility', 'responsiveUtility', 'mergedUtility']) {
      let call = findDeclaration(name).initializer;
      while (ts.isCallExpression(call)) {
        const signature = checker.getResolvedSignature(call);
        const parameter = call.expression.getText().endsWith('.merge')
          ? 'styles: StyleMergeItems'
          : 'items: ClassNameItems';
        assert.equal(checker.signatureToString(signature), '(...' + parameter + '): ClassNameStyle');
        if (!ts.isPropertyAccessExpression(call.expression)) break;
        call = call.expression.expression;
      }
    }
    for (const name of ['utility', 'chainedUtility', 'responsiveUtility']) {
      assert.equal(display(name), 'ClassNameStyle');
    }
    assert.equal(display('values'), 'Style[]');
    assert.equal(display('classes'), 'ClassNameStyle');
    assert.equal(display('valueSlot'), 'Slot');
    assert.equal(display('valueOverride'), 'SlotOverride');
    assert.equal(display('valueScope'), 'Scope');
    assert.equal(display('valueTarget'), 'ScopeTarget');
    assert.equal(display('valueSelector'), 'StyleSelector');
    assert.equal(display('valueRule'), 'SelectorOverride');
    assert.equal(display('valueSheet'), 'Sheet');
    checkTypeFiles(program.getSourceFiles().map((source) => source.fileName));
    console.log(`Strict TypeScript 5.9 packed consumer passed: ${ts.ModuleResolutionKind[moduleResolution]}`);
    const nativeConfig = join(temp, 'tsconfig.native.json');
    writeFileSync(
      nativeConfig,
      JSON.stringify({
        compilerOptions: {
          module: ts.ModuleKind[module],
          moduleResolution: ts.ModuleResolutionKind[moduleResolution],
          target: 'ES2020',
          lib: ['ESNext', 'DOM', 'DOM.Iterable'],
          strict: true,
          noUncheckedIndexedAccess: true,
          exactOptionalPropertyTypes: true,
          skipLibCheck: false,
          noEmit: true,
          jsx: 'react-jsx',
          jsxImportSource: '@fluentic/style/plugin/jsx',
          esModuleInterop: true,
          types: ['node', 'react'],
        },
        files,
      }),
    );
    const native = spawnSync(process.execPath, [
      join(temp, 'node_modules/typescript-native/bin/tsc'),
      '-p',
      nativeConfig,
      '--listFiles',
      '--pretty',
      'false',
    ], { cwd: temp, encoding: 'utf8' });
    assert.equal(native.status, 0, native.stdout + native.stderr);
    checkTypeFiles(native.stdout.split(/\r?\n/));
    console.log(`Strict TypeScript 7 packed consumer passed: ${ts.ModuleResolutionKind[moduleResolution]}`);
  }
  // Libraries that export inferred factories must be able to emit declarations.
  writeFileSync(
    join(temp, 'factories.ts'),
    `
import { createStyleFn, createClassNameFn, classNameTransform } from '@fluentic/style';
import { PrioritySelectors } from '@fluentic/style/selector';
const selectors = { ...PrioritySelectors, over: PrioritySelectors.hover };
export const { style } = createStyleFn({ selectors });
export const { className } = createClassNameFn({
  selectors,
  transform: classNameTransform<'bold'>({ transform: () => ({ fontWeight: 700 }) }),
});
`,
  );
  for (const compiler of ['typescript', 'typescript-native']) {
    run(process.execPath, [
      join(temp, 'node_modules', compiler, 'bin/tsc'),
      '--strict',
      '--skipLibCheck',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--declaration',
      '--emitDeclarationOnly',
      'factories.ts',
    ]);
    const declarations = readFileSync(join(temp, 'factories.d.ts'), 'utf8');
    assert.match(declarations, /\.StyleFn</);
    assert.match(declarations, /\.ClassNameFn</);
  }
  run('node', [
    '--input-type=module',
    '-e',
    `
    import { style } from '@fluentic/style';
    import { plugin } from '@fluentic/style/plugin/vite';
    import '@fluentic/style/compiler';
    if (typeof style !== 'function' || plugin().name !== 'fluentic-style') throw new Error('Invalid runtime exports');
  `,
  ]);
  run('node', [
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    globalThis.FLUENTIC_STYLE_BUILD_CONFIG = JSON.stringify({
      hoist: true,
      css: { layers: ['reset', 'global', '$layer'] },
    });
    globalThis.FLUENTIC_STYLE_DEV_CONFIG = '{}';
    const { createExtractedStyle, createExtractedToken, withTokens } =
      await import('@fluentic/style/builder/extract');
    const { getClassName } = await import('@fluentic/style/entry/prod/runtime');
    const { jsx } = await import('@fluentic/style/plugin/jsx/jsx-runtime');
    const height = createExtractedToken('height-demo', null);
    const template = createExtractedStyle([
      ['height', 'height-class', [1, '--height-demo', height, 1]],
    ]);
    for (const value of [32, 49, 39, 65, 78]) {
      const bound = withTokens(template, [height(value)]);
      const expected = { className: 'height-class', style: { '--height-demo': value + 'px' } };
      assert.deepEqual(getClassName(bound), expected);
      assert.deepEqual(jsx('div', { css: bound }).props, expected);
    }
    console.log('Packed production token bindings passed.');
    `,
  ]);
  // Exercise the compiler-generated base import from the installed tarball.
  for (const source of ['@fluentic/style/plugin/jsx', '@fluentic/style/jsx']) {
    for (const dev of [false, true]) {
      const compiled = ts.transpileModule(
        `
        const props = { key: 'spread', css: false, className: 'existing' };
        export const element = <div {...props} key="explicit"><span />child</div>;
      `,
        {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2020,
            jsx: dev ? ts.JsxEmit.ReactJSXDev : ts.JsxEmit.ReactJSX,
            jsxImportSource: source,
          },
          fileName: 'fallback.tsx',
        },
      ).outputText;
      assert.match(compiled, /import.*createElement.*from/);
      assert(compiled.includes(`from "${source}"`), 'Fallback must import the base path');
      writeFileSync(join(temp, 'fallback.mjs'), compiled);
      const conditions = dev ? ['--conditions=development'] : [];
      for (const server of source.endsWith('/plugin/jsx') ? [false, true] : [false]) {
        run('node', [
          ...conditions,
          ...(server ? ['--conditions=react-server'] : []),
          '--input-type=module',
          '-e',
          `
          import assert from 'node:assert/strict';
          // Match the configuration normally supplied by the bundler plugin.
          globalThis.FLUENTIC_STYLE_BUILD_CONFIG = JSON.stringify({ hoist: false, css: {} });
          const { element } = await import('./fallback.mjs');
          const { createElement } = await import('${source}');
          const { createElement: expected } = await import('${packageRoot}/dist/${
            source.endsWith('/plugin/jsx')
              ? `entry/${server ? 'rsc-' : ''}${dev ? 'dev' : 'prod'}/jsx-runtime`
              : 'jsx/jsx-runtime'
          }.js');
          assert.equal(createElement, expected);
          assert.equal(element.key, 'explicit');
          assert.equal(element.props.className, 'existing');
          assert.equal('css' in element.props, false);
          assert.equal(element.props.children.length, 2);
          assert.equal(element.props.children[1], 'child');
          `,
        ]);
      }
    }
  }
  // Run the scope regression through the installed package's public compiler
  // and execute its output with the installed production runtime.
  run(process.execPath, [
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    import { writeFileSync } from 'node:fs';
    import { createCompiler } from '@fluentic/style/compiler';
    // Supply the build configuration normally injected by the bundler.
    globalThis.FLUENTIC_STYLE_BUILD_CONFIG = JSON.stringify({ hoist: true, css: {} });
    const { getClassName } = await import('@fluentic/style/entry/prod/runtime');
    for (const hoist of [true, false]) {
      for (const parameter of ['record', 'item']) {
        const compiler = createCompiler({
          projectDir: process.cwd(), cacheDir: './.scope-cache', runtimeMode: 'prod',
        }, { hoist, cache: { persistent: false } });
        const code = "import { style } from '@fluentic/style';" +
          "export function makeStyles(rows, colors) {" +
          "const records = new Map();" +
          "for (const row of rows) { const key = row.id;" +
          "const record = { color: colors.get(key) ?? 'gray' }; records.set(key, record); }" +
          "return [...records.values()].map(" + parameter +
          " => style({ background: " + parameter + ".color })); }";
        const result = compiler.compileExtract({
          code, filePath: process.cwd() + '/scope-' + parameter + '-' + hoist + '.tsx', sourcemap: null,
        });
        assert(result);
        const filename = './scope-' + parameter + '-' + hoist + '.mjs';
        writeFileSync(filename, result.code);
        const { makeStyles } = await import(filename);
        const styles = makeStyles([{ id: 'one' }, { id: 'two' }], new Map([['one', 'blue']]));
        assert.deepEqual(styles.map(style => Object.values(getClassName(style).style ?? {})),
          [['blue'], ['gray']]);
      }
    }
    console.log('Packed compiler scope and hoisting controls passed.');
  `,
  ]);
  for (const example of ['basic', 'preact-basic', 'solid-basic', 'tailwind']) {
    const dest = join(temp, example);
    cpSync(join(root, 'examples', example), dest, {
      recursive: true,
      filter: (file) => !['node_modules', 'dist', '.cache'].includes(file.split('/').at(-1)),
    });
    if (example === 'basic') {
      const main = join(dest, 'src/main.tsx');
      const original = readFileSync(main, 'utf8');
      assert(original.includes('<Page />'), 'React fixture must contain the page render');
      writeFileSync(main, original.replace('<Page />', `<Page {...{ key: 'spread' }} key='explicit' />`));
    }
    rmSync(join(dest, 'package.json'));
    writeFileSync(
      join(dest, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2020',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          types: ['vite/client'],
          strict: true,
          noUncheckedIndexedAccess: true,
          skipLibCheck: false,
          noEmit: true,
          jsx: example === 'solid-basic' ? 'preserve' : 'react-jsx',
          jsxImportSource: example === 'solid-basic'
            ? 'solid-js'
            : example === 'preact-basic'
            ? 'preact'
            : '@fluentic/style/plugin/jsx',
          esModuleInterop: true,
        },
        include: ['src'],
      }),
    );
    run(process.execPath, [join(temp, 'node_modules/typescript-native/bin/tsc'), '-p', dest]);
    run('node', [join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'build'], dest);
  }
  console.log('Packed package checks passed.');
  rmSync(temp, { recursive: true, force: true });
} catch (error) {
  console.error(`Package test retained at ${temp}`);
  throw error;
}
