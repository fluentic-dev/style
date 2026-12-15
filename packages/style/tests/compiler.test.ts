import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { URL } from 'node:url';
import { formatClassName } from '../atomic/debug/className';
import { compareLayerPriority, type LayerPriority } from '../atomic/layer';
import { escapeCssIdent } from '../atomic/utils/cssIdent';
import { normalizeDebugKeywordValue, normalizePropertyName, sanitizeDebugPropertyName } from '../atomic/utils/debug';
import { BUILDER_TYPE_STYLE } from '../builder/data/const';
import { CompilerRuntimeMode, CssPropPresets } from '../compiler';
import { createImportSourceMatcher } from '../compiler/utils/import_source';
import webpackLoader from '../plugin/bundler/webpack/loader';
import { webpackRegistry } from '../plugin/bundler/webpack/utils';
import nextStylePlugin from '../plugin/nextjs';
import { writeCacheFile } from '../plugin/utils/cache';
import {
  createDefaultedTailwindStyleConfig,
  createTailwindClassNamePreset,
  createTailwindStyleTransform,
  defaultTailwindColors,
  TailwindSelectors,
} from '../presets/tailwind';
import { classNameTransform, classNameValue, createClassNameFn } from '../style';
import {
  assertCompileError,
  before,
  BUILDER_STATE,
  countOccurrences,
  createCompiler,
  createNamedTokens,
  createPluginCompiler,
  createStyleFn,
  createTransformFilter,
  createWebpackRuntimeModuleSource,
  deepEqual,
  equal,
  fileURLToPath,
  getCallStringArgs,
  getCssClassNames,
  includes,
  injectDevCssLink,
  injectStyleDebugData,
  nextLoader,
  nextRegistry,
  notEqual,
  notIncludes,
  prependWebpackRuntimeEntry,
  readFileSync,
  selector,
  style,
  test,
  testDir,
  transformCssOutput,
  viteStylePlugin,
} from './setup';

test('debug utility normalizers keep property and keyword names class-safe', () => {
  equal(normalizePropertyName(' backgroundColor '), 'background-color');
  equal(normalizePropertyName('margin_inlineStart'), 'margin-inline-start');

  equal(sanitizeDebugPropertyName('--token-surface'), 'token-surface');
  equal(sanitizeDebugPropertyName(' color / accent '), 'color-accent');
  equal(sanitizeDebugPropertyName('___'), '');

  equal(normalizeDebugKeywordValue(' Inline-Flex '), 'inline-flex');
  equal(normalizeDebugKeywordValue('-invalid'), null);
  equal(normalizeDebugKeywordValue('var(--x)'), null);

  equal(
    escapeCssIdent('[background-color:color-mix(in_oklab,_currentColor_12%,_transparent)]--abc'),
    '\\[background-color\\:color-mix\\(in_oklab\\,_currentColor_12\\%\\,_transparent\\)\\]--abc',
  );
});

test('debug class name formatter drops optional segments and applies length modes', () => {
  const format = '[(atRule:5)-][(scopeSelector:10!)-][(property:12)][-(selector)][-(value)]';

  equal(
    formatClassName(format, 'abc123', {
      atRule: 'container',
      scopeSelector: 'card-content-area',
      property: 'color',
      selector: 'hover',
      value: 'red',
    }),
    'card-conte-color-hover-red--abc123',
  );

  equal(
    formatClassName(format, 'def456', {
      atRule: 'dark',
      scopeSelector: null,
      property: 'background-color',
      selector: 'focus',
      value: null,
    }),
    'dark--focus--def456',
  );

  equal(
    formatClassName(format, 'ghi789', {
      atRule: null,
      scopeSelector: null,
      property: 'color',
      selector: null,
      value: null,
    }),
    'color--ghi789',
  );

  equal(
    formatClassName('$hash--[(property)]', null, {
      atRule: null,
      scopeSelector: null,
      property: 'color',
      selector: null,
      value: null,
    }),
    '$hash--color',
  );

  equal(
    formatClassName('$hash--[(property)]', 'jkl012', {
      atRule: null,
      scopeSelector: null,
      property: 'color',
      selector: null,
      value: null,
    }),
    'jkl012--color',
  );

  equal(
    formatClassName('[(property)]-[$hash]', 'mno345', {
      atRule: null,
      scopeSelector: null,
      property: 'color',
      selector: null,
      value: null,
    }),
    'color-mno345',
  );

  equal(
    formatClassName('[(atRule)-](property)[-(value)]-$hash', 'nop678', {
      atRule: null,
      scopeSelector: null,
      property: '',
      selector: null,
      value: null,
    }),
    '-nop678',
  );
});

test('debug transform leaves unrelated calls inside exported arrow components unchanged', () => {
  const result = injectStyleDebugData(
    `
import { style } from './custom-style';
import { t } from '@fluentic/i18n';

const styles = { label: style({ display: 'grid' }) };
export const Component = () => <label css={styles.label}>{t.jsx('Rows per page')}</label>;
const Other = () => t.jsx('Other');
export { Other };
export const compute = () => Math.max(1, 2);
export const Styled = () => style({ color: 'red' });
`,
    '/project/src/Component.tsx',
    {
      rootDir: '/project',
      importSources: [{ source: './custom-style', name: 'style', styleFn: style }],
    },
  );

  includes(result.code, "t.jsx('Rows per page')");
  includes(result.code, "t.jsx('Other')");
  includes(result.code, 'Math.max(1, 2)');
  equal(countOccurrences(result.code, '$$debug: true'), 2);
  includes(result.code, '$$elementDebug: true');
});

test('debug transform injects host element marker metadata from css prop label', () => {
  const result = injectStyleDebugData(
    `
import { style } from '@fluentic/style';

const css = {
  container: style({ color: 'red' }),
  label: style({ color: 'black' }),
};

export function App() {
  return <main css={[css.container, css.label]} />;
}
`,
    '/project/src/App.tsx',
    {
      rootDir: '/project',
      css: { debugElementClassName: true },
    },
  );

  includes(result.code, '$$elementDebug: true');
  includes(result.code, 'css={[{');
  includes(result.code, 'label: "container"');
  includes(result.code, 'sourceUrl: _');
  includes(result.code, 'loc: [');
});

test('debug transform points element marker metadata at host element', () => {
  const result = injectStyleDebugData(
    `
import { style } from '@fluentic/style';

const css = { root: style({ color: 'red' }) };

export function App() {
  return (
    <main
      id="demo"
      css={css.root}
    />
  );
}
`,
    '/project/src/App.tsx',
    { rootDir: '/project' },
  );

  includes(result.code, '$$elementDebug: true');
  includes(result.code, 'label: "root"');
  includes(result.code, 'loc: [8, 5]');
});

test('debug transform accepts top-level element marker option', () => {
  const result = injectStyleDebugData(
    `
import { style } from '@fluentic/style';

const container = style({ color: 'red' });

export function App() {
  return <main css={container} />;
}
`,
    '/project/src/App.tsx',
    {
      rootDir: '/project',
      debugElementClassName: true,
    },
  );

  includes(result.code, '$$elementDebug: true');
});

test('debug transform injects host element marker metadata by default', () => {
  const result = injectStyleDebugData(
    `
import { style } from '@fluentic/style';

const container = style({ color: 'red' });

export function App() {
  return <main css={container} />;
}
`,
    '/project/src/App.tsx',
    { rootDir: '/project' },
  );

  includes(result.code, '$$elementDebug: true');
});

test('debug transform injects createTheme callsite metadata', () => {
  const result = injectStyleDebugData(
    `
import { createTheme, createToken } from '@fluentic/style';

const color = createToken('blue');
export const theme = createTheme([color('red')]);
`,
    '/project/src/styles.ts',
    { rootDir: '/project' },
  );

  includes(result.code, "createTheme([color('red', {");
  includes(result.code, 'filePath: _styleDebugSourceUrl');
  includes(result.code, 'line: 5');
  includes(result.code, "color('red', { $$debug: true");
});

test('debug transform maps slot override chain merge fields to the merge call', () => {
  const result = injectStyleDebugData(
    `
import { style } from '@fluentic/style';

const localSlotMergeInteraction = style({
  outline: '3px solid #facc15',
});

const buttonBaseStyles = {
  container: style.slot({ color: 'black' }),
};

export const slotOverrideChainTheme = style.scope([
  buttonBaseStyles.container({
    color: '#ffffff',
  }).merge(localSlotMergeInteraction),
]);
`,
    '/project/src/page.tsx',
    { rootDir: '/project', sourcemapTrace: 'style' },
  );

  includes(result.code, '}).merge(localSlotMergeInteraction, { $$debug: true, loc: [15, 6]');
  includes(result.code, '"outline": { 0: [15, 6], 1: [5, 3] }');
  notIncludes(result.code, '}).merge(localSlotMergeInteraction, { $$debug: true, loc: [12, 3]');
  notIncludes(result.code, '}).merge(localSlotMergeInteraction, { $$debug: true, loc: [13, 3]');
});

test('debug transform skips host element marker metadata when explicitly disabled', () => {
  const result = injectStyleDebugData(
    `
import { style } from '@fluentic/style';

const container = style({ color: 'red' });

export function App() {
  return <main css={container} />;
}
`,
    '/project/src/App.tsx',
    {
      rootDir: '/project',
      dev: { elementClassName: false },
    },
  );

  notIncludes(result.code, '$$elementDebug: true');
});

test('compiler extracts scope base and parent selector rules', () => {
  const compiler = createCompiler({
    layer: false,
    css: { classNamePrefix: 't', debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = {
  container: style.slot({ display: 'flex' }),
  label: style.slot({ color: 'black' }),
};

const scope = style.scope([
  styles.label({ color: 'pink' }),
]).hover([
  styles.label({ color: 'blue' }),
]);
`,
    '/tmp/compiler-scope-parent-selector.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedScope');
  includes(result.code, '1]');
  includes(css, 'color: pink');
  includes(css, 'color: blue');
  includes(css, ':where(');
  includes(css, ':hover)');
});

test('compiler extracts merged style chains', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const interaction = style({ borderColor: 'gray' })
  .hover({ color: 'blue' })
  .active({ color: 'red' });

const button = style({ color: 'black' })
  .merge(interaction)
  .focusVisible({ outlineColor: 'purple' });
`,
    '/tmp/compiler-merge-style.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.merge(');
  includes(css, 'color: black');
  includes(css, 'border-color: gray');
  includes(css, ':hover');
  includes(css, 'color: blue');
  includes(css, ':active');
  includes(css, 'color: red');
  includes(css, ':focus-visible');
  includes(css, 'outline-color: purple');
});

test('compiler extracts class name style chains', () => {
  const { className: cx } = createClassNameFn({
    selectors: {
      hover: selector(':hover'),
    },
    transform: classNameTransform({
      transform(className) {
        if (className === 'text-red') return { color: 'red' };
        if (className === 'bg-blue') return { backgroundColor: 'blue' };
        return {};
      },
    }),
  });
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: './style',
      name: 'cx',
      styleFn: cx,
    }],
  });
  const result = compiler.transform(
    `
import { cx } from './style';

const button = cx('text-red').hover('bg-blue');
`,
    '/tmp/compiler-classname.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedStyle');
  includes(css, 'color: red');
  includes(css, 'background-color: blue');
  includes(css, ':hover');
});

test('compiler uses transform class name labels when extracting classNameValue', () => {
  const sx = createStyleFn({
    style: null as any,
    selectors: {},
    transform: {
      transform() {
        return {
          color: classNameValue('red', 'text-danger'),
        };
      },
    },
  }).style;
  const compiler = createCompiler({
    layer: false,
    css: {
      debugClassName: true,
      transformClassNameFormat: '$hash--(className)',
    },
    importSources: [{
      source: './sx',
      name: 'sx',
      styleFn: sx,
    }],
  });
  const result = compiler.transform(
    `
import { sx } from './sx';

const button = sx({
  color: 'ignored',
});
`,
    '/tmp/compiler-transform-class-name-value.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '--text-danger');
  includes(css, 'color: red');
  notIncludes(css, 'color-red-');
});

test('compiler preserves extracted style merge item order', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const shared = style({ color: 'blue' });

export const button = style({ color: 'black' })
  .merge(shared)
  .hover({ color: 'red' });
`,
    '/tmp/compiler-merge-style-order.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  notIncludes(result.code, '.merge(');

  const buttonCode = result.code.slice(result.code.indexOf('export const button'));
  const localBaseIndex = buttonCode.indexOf('color-black');
  const sharedIndex = buttonCode.indexOf('color-blue');
  const localHoverIndex = buttonCode.indexOf('color-hover-red');

  if (
    localBaseIndex === -1 ||
    sharedIndex === -1 ||
    localHoverIndex === -1 ||
    !(localBaseIndex < sharedIndex && sharedIndex < localHoverIndex)
  ) {
    throw new Error(`expected merge output to preserve base -> merged style -> hover order:\n${result.code}`);
  }
});

test('compiler detects chain merge methods from selector config', () => {
  const ui = createStyleFn({
    style: null as any,
    selectors: {
      compose: selector('...'),
      hover: selector(':hover'),
    },
  }).style;

  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: /ui-style$/,
      name: 'ui',
      styleFn: ui,
    }],
  });
  const result = compiler.transform(
    `
import { ui } from './ui-style';

const shared = ui({ borderColor: 'gray' })
  .hover({ color: 'blue' });

export const button = ui({ color: 'black' })
  .compose(shared);
`,
    '/tmp/compiler-selector-merge-alias.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.compose(');
  includes(css, 'color: black');
  includes(css, 'border-color: gray');
  includes(css, ':hover');
  includes(css, 'color: blue');
});

test('compiler sourcemap toStyle traces merged rules to the merge call', () => {
  const code = [
    `import { style } from '@fluentic/style';`,
    ``,
    `const base = style.raw({`,
    `  color: 'blue',`,
    `});`,
    ``,
    `const interaction = style({`,
    `  ...base,`,
    `  borderColor: 'gray',`,
    `});`,
    ``,
    `export const button = style({ backgroundColor: 'white' })`,
    `  .merge(interaction);`,
  ].join('\n');
  const mergeLine = code.split('\n').findIndex((line) => line.includes('.merge')) + 1;
  const mergeColumn = code.split('\n')[mergeLine - 1].indexOf('merge') + 1;
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: null,
    options: {
      css: { layer: false, debugClassName: true },
      dev: { sourcemapMode: 'style' },
    },
  });
  const result = compiler.compiler.compileExtract({
    code,
    filePath: '/tmp/compiler-merge-trace-style.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  equal(
    result.rules.some((rule) =>
      rule.css.includes('color: blue') &&
      rule.trace?.line === mergeLine &&
      rule.trace?.column === mergeColumn
    ),
    true,
  );
  equal(
    result.rules.some((rule) =>
      rule.css.includes('border-color: gray') &&
      rule.trace?.line === mergeLine &&
      rule.trace?.column === mergeColumn
    ),
    true,
  );
});

test('compiler sourcemap toStyle traces scope merge rules to the merge call', () => {
  const code = [
    `import { style } from '@fluentic/style';`,
    ``,
    `const styles = {`,
    `  button: style.slot({`,
    `    color: 'black',`,
    `  }),`,
    `};`,
    ``,
    `const cancelTheme = style.scope([`,
    `  styles.button({`,
    `    boxShadow: '0 10px 24px rgba(15, 23, 42, 0.08)',`,
    `  }),`,
    `]);`,
    ``,
    `export const mergedTheme = style.scope()`,
    `  .merge(cancelTheme);`,
  ].join('\n');
  const mergeLine = code.split('\n').findIndex((line) => line.includes('.merge')) + 1;
  const mergeColumn = code.split('\n')[mergeLine - 1].indexOf('merge') + 1;
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: null,
    options: {
      css: { layer: false, debugClassName: true },
      dev: { sourcemapMode: 'style' },
    },
  });
  const result = compiler.compiler.compileExtract({
    code,
    filePath: '/tmp/compiler-scope-merge-trace-style.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  equal(
    result.rules.some((rule) =>
      rule.css.includes('box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08)') &&
      rule.trace?.line === mergeLine &&
      rule.trace?.column === mergeColumn
    ),
    true,
  );
});

test('compiler sourcemap toStyle traces scope slot override merge to the merge call', () => {
  const code = [
    `import { style } from '@fluentic/style';`,
    ``,
    `const styles = {`,
    `  button: style.slot({ color: 'black' }),`,
    `};`,
    ``,
    `const override = styles.button({`,
    `  boxShadow: '0 10px 24px rgba(15, 23, 42, 0.08)',`,
    `});`,
    ``,
    `export const mergedTheme = style.scope()`,
    `  .merge(override);`,
  ].join('\n');
  const mergeLine = code.split('\n').findIndex((line) => line.includes('.merge')) + 1;
  const mergeColumn = code.split('\n')[mergeLine - 1].indexOf('merge') + 1;
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: null,
    options: {
      css: { layer: false, debugClassName: true },
      dev: { sourcemapMode: 'style' },
    },
  });
  const result = compiler.compiler.compileExtract({
    code,
    filePath: '/tmp/compiler-scope-slot-override-merge-trace-style.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  equal(
    result.rules.some((rule) =>
      rule.css.includes('box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08)') &&
      rule.trace?.line === mergeLine &&
      rule.trace?.column === mergeColumn
    ),
    true,
  );
});

test('compiler sourcemap toStyle traces slot override chain merge to the merge call', () => {
  const code = [
    `import { style } from '@fluentic/style';`,
    ``,
    `const shared = style({`,
    `  boxShadow: '0 10px 24px rgba(15, 23, 42, 0.08)',`,
    `});`,
    `const styles = {`,
    `  button: style.slot({ color: 'black' }),`,
    `};`,
    ``,
    `export const theme = style.scope([`,
    `  styles.button({ color: 'red' }).merge(shared),`,
    `]);`,
  ].join('\n');
  const mergeLine = code.split('\n').findIndex((line) => line.includes('.merge')) + 1;
  const mergeColumn = code.split('\n')[mergeLine - 1].indexOf('merge') + 1;
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: null,
    options: {
      css: { layer: false, debugClassName: true },
      dev: { sourcemapMode: 'style' },
    },
  });
  const result = compiler.compiler.compileExtract({
    code,
    filePath: '/tmp/compiler-slot-override-chain-merge-trace-style.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  equal(
    result.rules.some((rule) =>
      rule.css.includes('box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08)') &&
      rule.trace?.line === mergeLine &&
      rule.trace?.column === mergeColumn
    ),
    true,
  );
});

test('compiler sourcemap toStyle traces slot base merge to the merge call', () => {
  const code = [
    `import { style } from '@fluentic/style';`,
    ``,
    `const shared = style({`,
    `  boxShadow: '0 10px 24px rgba(15, 23, 42, 0.08)',`,
    `});`,
    `const styles = {`,
    `  button: style.slot({ color: 'black' })`,
    `    .merge(shared),`,
    `};`,
    ``,
    `export const theme = style.scope([`,
    `  styles.button({ color: 'red' }),`,
    `]);`,
  ].join('\n');
  const mergeLine = code.split('\n').findIndex((line) => line.includes('.merge')) + 1;
  const mergeColumn = code.split('\n')[mergeLine - 1].indexOf('merge') + 1;
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: null,
    options: {
      css: { layer: false, debugClassName: true },
      dev: { sourcemapMode: 'style' },
    },
  });
  const result = compiler.compiler.compileExtract({
    code,
    filePath: '/tmp/compiler-slot-base-merge-trace-style.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  equal(
    result.rules.some((rule) =>
      rule.css.includes('box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08)') &&
      rule.trace?.line === mergeLine &&
      rule.trace?.column === mergeColumn
    ),
    true,
  );
});

test('compiler sourcemap toValue traces merged rules to original fields', () => {
  const code = [
    `import { style } from '@fluentic/style';`,
    ``,
    `const base = style.raw({`,
    `  color: 'blue',`,
    `});`,
    ``,
    `const interaction = style({`,
    `  ...base,`,
    `  borderColor: 'gray',`,
    `});`,
    ``,
    `export const button = style({ backgroundColor: 'white' })`,
    `  .merge(interaction);`,
  ].join('\n');
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: null,
    options: {
      css: { layer: false, debugClassName: true },
      dev: { sourcemapMode: 'value' },
    },
  });
  const result = compiler.compiler.compileExtract({
    code,
    filePath: '/tmp/compiler-merge-trace-value.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  equal(
    result.rules.some((rule) =>
      rule.css.includes('color: blue') &&
      rule.trace?.line === 4 &&
      rule.trace?.column === 3
    ),
    true,
  );
  equal(
    result.rules.some((rule) =>
      rule.css.includes('border-color: gray') &&
      rule.trace?.line === 9 &&
      rule.trace?.column === 3
    ),
    true,
  );
});

test('compiler extracts merged style chains into slots', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const interaction = style({ borderColor: 'gray' })
  .hover({ color: 'blue' });

const button = style.slot({ color: 'black' })
  .merge(interaction);
`,
    '/tmp/compiler-merge-slot.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.merge(');
  includes(result.code, 'createExtractedSlot');
  includes(css, 'color: black');
  includes(css, 'border-color: gray');
  includes(css, ':hover');
  includes(css, 'color: blue');
});

test('compiler keeps local style merge when slot chain continues after merge', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { combineStyle, style } from '@fluentic/style';

const interaction = style({
  outline: '3px solid #facc15',
  outlineOffset: 3,
}).hover({
  transform: 'translateY(-2px)',
});

const styles = {
  button: style.slot({
    color: '#ffffff',
  }).merge(interaction).focusVisible({
    outlineColor: '#5eead4',
  }),
};

const theme = style.scope([
  styles.button({
    backgroundColor: '#be123c',
  }).merge(interaction).focusVisible({
    outlineColor: '#fda4af',
  }),
]);

const css = combineStyle(styles);
export const view = <button css={css.button} />;
`,
    '/tmp/compiler-slot-continued-merge.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'outline: 3px solid #facc15');
  includes(css, 'outline-offset: 3px');
  includes(css, 'transform: translateY(-2px)');
  includes(css, 'outline-color: #5eead4');
  includes(result.code, 'createExtractedSlot');
  includes(result.code, 'outline--');
  includes(result.code, 'outline-offset--');
  notIncludes(result.code, '.merge(');
});

test('compiler preserves local style merge order when slot chain continues', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const interaction = style({ color: 'black' })
  .hover({ color: 'blue' });

const button = style.slot({ color: 'white' })
  .merge(interaction)
  .hover({ color: 'red' });
`,
    '/tmp/compiler-slot-continued-merge-order.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const code = result.code.slice(result.code.indexOf('const button'));

  includes(code, 'createExtractedSlot');
  before(code, 'color-white--', 'color-black--');
  before(code, 'color-black--', 'color-hover-blue--');
  before(code, 'color-hover-blue--', 'color-hover-red--');
  notIncludes(result.code, '.merge(');
});

test('compiler extracts continued local style merges without debug class metadata', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const interaction = style({
  outline: '3px solid #facc15',
  outlineOffset: 3,
}).hover({
  transform: 'translateY(-2px)',
});

const button = style.slot({
  color: '#ffffff',
}).merge(interaction).focusVisible({
  outlineColor: '#5eead4',
});
`,
    '/tmp/compiler-slot-continued-merge-no-debug.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedSlot');
  includes(css, 'outline: 3px solid #facc15');
  includes(css, 'outline-offset: 3px');
  includes(css, 'transform: translateY(-2px)');
  includes(css, 'outline-color: #5eead4');
  notIncludes(result.code, '.merge(');
});

test('compiler extracts static merge helper with direct multi-styleFn chains', () => {
  const sx = createStyleFn({
    style: null as any,
    selectors: {
      hover: selector(':hover'),
    },
    transform: {
      transform(style: Record<string, unknown>) {
        const result = { ...style };
        if (result.row === true) {
          delete result.row;
          result.display = 'flex';
          result.flexDirection = 'row';
        }
        return result;
      },
    },
  }).style;

  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: './sx-*',
      name: 'sx',
      styleFn: sx,
    }],
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { sx } from './sx-style';

const button = style.merge(
  style.slot({ color: 'black' }),
  sx({ row: true }),
  sx().hover({ color: 'blue' }),
);
`,
    '/tmp/compiler-static-merge-multi-stylefn.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.merge(');
  includes(result.code, 'createExtractedSlot');
  includes(css, 'color: black');
  includes(css, 'display: flex');
  includes(css, 'flex-direction: row');
  includes(css, ':hover');
  includes(css, 'color: blue');
});

test('compiler transforms dynamic tailwind scale refs before hoisting runtime variables', () => {
  const tw = createStyleFn({
    selectors: TailwindSelectors,
    transform: createTailwindStyleTransform(createDefaultedTailwindStyleConfig({
      theme: {
        colors: defaultTailwindColors,
      },
    })),
  }).style;
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: './tw',
      name: 'tw',
      styleFn: tw,
    }],
  });
  const result = compiler.transform(
    `
import { tw } from './tw';

export function Button({ isDanger }: { isDanger: boolean }) {
  return (
    <button
      css={tw({
        px: '$4',
        bg: isDanger ? '$red.600' : '$blue.600',
      }).hover({
        bg: isDanger ? '$red.700' : '$blue.700',
      })}
    />
  );
}
`,
    '/tmp/compiler-tailwind-dynamic.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'padding-inline: 1rem');
  includes(css, 'background-color: var(--var-');
  includes(css, ':hover');
  includes(result.code, 'oklch(57.7% 0.245 27.325)');
  includes(result.code, 'oklch(54.6% 0.245 262.881)');
  includes(result.code, 'oklch(50.5% 0.213 27.518)');
  includes(result.code, 'oklch(48.8% 0.243 264.376)');
  notIncludes(result.code, 'transformExtractedValue');
  notIncludes(result.code, "from './tw'");
  notIncludes(result.code, '$red.600');
  notIncludes(result.code, '$blue.600');
  notIncludes(result.code, '$red.700');
  notIncludes(result.code, '$blue.700');
});

test('compiler leaves opaque tailwind runtime values on regular token binding path', () => {
  const tw = createStyleFn({
    selectors: TailwindSelectors,
    transform: createTailwindStyleTransform(createDefaultedTailwindStyleConfig({
      theme: {
        colors: defaultTailwindColors,
      },
    })),
  }).style;
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: './tw',
      name: 'tw',
      styleFn: tw,
    }],
  });
  const result = compiler.transform(
    `
import { tw } from './tw';

export function Swatch({ swatch }) {
  return <span css={tw({ bg: swatch })} />;
}
`,
    '/tmp/compiler-tailwind-opaque-runtime.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'createExtractedToken');
  includes(result.code, 'withTokens');
  includes(result.code, '_fluenticToken(swatch)');
  includes(result.css.join('\n'), 'background-color: var(--var-');
  notIncludes(result.code, 'transformExtractedValue');
  notIncludes(result.code, "from './tw'");
  notIncludes(result.code, '$blue.600');
});

test('tailwind class name preset maps arbitrary text length to font size', () => {
  const tailwind = createTailwindClassNamePreset({
    theme: {
      colors: {
        white: '#fff',
      },
    },
  });
  const { className: cx } = createClassNameFn({
    selectors: tailwind.selectors,
    transform: tailwind.transform,
  });
  const compiler = createCompiler({
    layer: false,
    importSources: [{
      source: './cx',
      name: 'cx',
      styleFn: cx,
    }],
  });
  const result = compiler.transform(
    `
import { cx } from './cx';

export const button = cx('text-white', 'text-[13px]', 'text-[color:purple]');
export const whiteButton = cx('text-white', 'text-[13px]');
`,
    '/tmp/compiler-tailwind-classname-arbitrary-text.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'color: #fff');
  includes(css, 'font-size: 13px');
  includes(css, 'color: purple');
  notIncludes(css, 'color: 13px');
});

test('import matching only resolves eligible files and memoizes lazy check access', () => {
  let calls = 0;
  const matcher = createImportSourceMatcher([
    { file: '/factory.ts', name: 'sx', styleFn: style },
    { source: '**/styles', name: 'css', styleFn: style },
    { check: (info) => info.name === 'ui' && info.file === null, styleFn: style },
    { check: (info) => info.name === 'ui' && info.file === '/factory.ts', styleFn: style },
  ], {
    prepare: (file) => file,
    resolve() {
      calls++;
      return '/factory.ts';
    },
  });
  const binding = { source: './styles', importer: '/entry.ts' };
  equal(matcher({ ...binding, name: 'unrelated' }), null);
  equal(!!matcher({ ...binding, name: 'css' }), true);
  equal(calls, 0);
  equal(!!matcher({ ...binding, name: 'ui' }), true);
  equal(calls, 1);
  equal(!!matcher({ ...binding, name: 'sx' }), true);
  equal(calls, 2);
});

test('compiler importSources can match source by regexp', () => {
  const sx = createStyleFn({
    style: null as any,
    selectors: {},
    transform: {
      transform(style: Record<string, unknown>) {
        return style.row === true ? { display: 'flex', flexDirection: 'row' } : style;
      },
    },
  }).style;

  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: /sx-style$/,
      name: 'sx',
      styleFn: sx,
    }],
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { sx } from './sx-style';

const button = style.merge(
  style({ color: 'black' }),
  sx({ row: true }),
);
`,
    '/tmp/compiler-regexp-import-source.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'color: black');
  includes(css, 'display: flex');
  includes(css, 'flex-direction: row');
});

test('compiler extracts merged scope chains', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = {
  label: style.slot({ color: 'black' }),
};

const interactiveScope = style.scope([
  styles.label({ color: 'blue' }),
]).hover([
  styles.label({ color: 'red' }),
]);

const mergedScope = style.scope().merge(interactiveScope);
`,
    '/tmp/compiler-merge-scope.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.merge(');
  includes(result.code, 'createExtractedScope');
  includes(css, 'color: blue');
  includes(css, ':hover');
  includes(css, 'color: red');
});

test('compiler extracts nested merged style chains', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const base = style({ borderColor: 'gray' })
  .hover({ color: 'blue' });

const pressed = style({ backgroundColor: 'white' })
  .merge(base)
  .active({ color: 'red' });

const leaf = style({ color: 'black' })
  .merge(pressed)
  .focusVisible({ outlineColor: 'purple' });
`,
    '/tmp/compiler-nested-merge-style.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.merge(');
  includes(css, 'color: black');
  includes(css, 'background-color: white');
  includes(css, 'border-color: gray');
  includes(css, ':hover');
  includes(css, 'color: blue');
  includes(css, ':active');
  includes(css, 'color: red');
  includes(css, ':focus-visible');
  includes(css, 'outline-color: purple');
});

test('compiler extracts cross-file merged style chains', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });

  const commonFilePath = testDir + 'fixtures/merge_common.ts';
  const commonResult = compiler.transform(readFileSync(commonFilePath, 'utf8'), commonFilePath);
  if (!commonResult) throw new Error('expected common merge compiler transform result');

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { sharedInteractive } from './fixtures/merge_common';

export const button = style({ color: '#0f172a' })
  .merge(sharedInteractive)
  .focusVisible({ outlineColor: '#7c3aed' });
`,
    fileURLToPath(new URL('./merge-entry.ts', import.meta.url)),
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(result.code, '.merge(');
  includes(result.code, 'createExtractedStyleMerge');
  includes(result.code, 'sharedInteractive');
  includes(css, 'color: #0f172a');
  includes(css, 'background-color: #ffffff');
  includes(css, 'border-color: #94a3b8');
  includes(css, ':hover');
  includes(css, 'color: #2563eb');
  includes(css, ':active');
  includes(css, 'color: #dc2626');
  includes(css, ':focus-visible');
  includes(css, 'outline-color: #7c3aed');
});

test('compiler trace cache invalidates when transitive imported values change', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'fluentic-style-trace-cache-'));
  const constantsPath = path.join(root, 'constants.ts');
  const sharedPath = path.join(root, 'shared.ts');
  const entryPath = path.join(root, 'entry.ts');

  writeFileSync(constantsPath, `export const sharedColor = 'red';\n`, 'utf8');
  writeFileSync(
    sharedPath,
    [
      `import { style } from '@fluentic/style';`,
      `import { sharedColor } from './constants';`,
      `export const shared = style.raw({ color: sharedColor });`,
    ].join('\n'),
    'utf8',
  );

  const code = [
    `import { style } from '@fluentic/style';`,
    `import { shared } from './shared';`,
    `export const rule = style({ ...shared, backgroundColor: 'white' });`,
  ].join('\n');

  const compiler = createPluginCompiler({
    dev: false,
    projectDir: root,
    cacheDir: path.join(root, '.cache'),
    runtimeMode: null,
    options: {
      css: {
        layer: false,
      },
    },
  });

  const first = compiler.compiler.compileExtract({
    code,
    filePath: entryPath,
    sourcemap: null,
  });
  if (!first) throw new Error('expected initial compiler transform result');
  includes(first.rules.map((rule) => rule.css).join('\n'), 'color: red');

  writeFileSync(constantsPath, `export const sharedColor = 'blue';\n`, 'utf8');
  const changedTime = new Date(Date.now() + 10_000);
  utimesSync(constantsPath, changedTime, changedTime);

  const second = compiler.compiler.compileExtract({
    code,
    filePath: entryPath,
    sourcemap: null,
  });
  if (!second) throw new Error('expected updated compiler transform result');

  const secondCss = second.rules.map((rule) => rule.css).join('\n');
  includes(secondCss, 'color: blue');
  notIncludes(secondCss, 'color: red');
});

test('compiler sorts parent-scoped rules after child base and before child selectors', () => {
  const compiler = createCompiler({
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = {
  container: style.slot({ display: 'flex' }),
  label: style.slot({ color: 'black' }).hover({ color: 'green' }),
};

const scope = style.scope().hover([
  styles.label({ color: 'blue' }).hover({ color: 'red' }),
]);
`,
    '/tmp/compiler-scope-parent-selector-layer-priority.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');
  const parentHoverBaseIndex = css.indexOf('color: blue');
  const childBaseIndex = css.indexOf('color: black');
  const childHoverIndex = css.indexOf('color: red');

  equal(parentHoverBaseIndex !== -1, true);
  equal(childBaseIndex !== -1, true);
  equal(childHoverIndex !== -1, true);
  includes(css, ':where(.-');
  equal(childBaseIndex < parentHoverBaseIndex, true);
  equal(parentHoverBaseIndex < childHoverIndex, true);
});

test('compiler evaluates style weight helper as static value metadata', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = {
  container: style.slot({
    display: style.weight('flex', 1),
  }),
  hidden: style.slot({
    display: 'none',
  }),
};
`,
    '/tmp/compiler-priority-helper.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedSlot');
  includes(css, 'display: none');
  includes(css, 'display: flex');
  equal(css.indexOf('display: none') < css.indexOf('display: flex'), true);
});

test('compiler includes style value weight in extracted class hash', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const one = style({
  display: style.weight('flex', 1),
});
const two = style({
  display: style.weight('flex', 2),
});
`,
    '/tmp/compiler-value-priority-class-hash.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const classNames = getCssClassNames(result.css);

  equal(classNames.length, 2);
  notEqual(classNames[0], classNames[1]);
});

test('compiler extracts important style values', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

const direct = style({
  color: style.important('red'),
  marginTop: style.important(8),
});

const weighted = style({
  color: style.weight(style.important('red'), 1),
});

const importantWeighted = style({
  color: style.important(style.weight('blue', 2)),
});

const sheet = createSheet([
  style.selector('.third-party-control', {
    borderColor: style.important('red'),
  }),
]);
`,
    '/tmp/compiler-important-style-values.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');
  const classNames = getCssClassNames(result.css);

  includes(css, 'color: red !important');
  includes(css, 'color: blue !important');
  includes(css, 'margin-top: 8px !important');
  includes(css, 'border-color: red !important');
  equal(classNames.length, 5);
});

test('compiler important checks reject raw values and important outside sheets', () => {
  const rawValueCompiler = createCompiler({
    check: { important: { rawValue: 'error' } },
  });
  let rawValueError: unknown;

  try {
    rawValueCompiler.transform(
      `
import { style } from '@fluentic/style';

export const invalid = style({ color: 'red !important' });
`,
      '/tmp/compiler-check-important-raw-value.ts',
    );
  } catch (error) {
    rawValueError = error;
  }

  assertCompileError(rawValueError, 'style.important');

  const outsideSheetCompiler = createCompiler({
    check: { important: { outsideSheet: 'error' } },
  });
  let outsideSheetError: unknown;

  try {
    outsideSheetCompiler.transform(
      `
import { style } from '@fluentic/style';

export const invalid = style({ color: style.important('red') });
`,
      '/tmp/compiler-check-important-outside-sheet.ts',
    );
  } catch (error) {
    outsideSheetError = error;
  }

  assertCompileError(outsideSheetError, 'style.weight');
});

test('compiler important outside-sheet checks allow createSheet rules', () => {
  const compiler = createCompiler({
    check: { important: { outsideSheet: 'error' } },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

export const sheet = createSheet([
  style.selector('.third-party-control', {
    color: style.important('red'),
  }),
]);
`,
    '/tmp/compiler-check-important-sheet.ts',
  );

  if (!result) throw new Error('expected compiler transform result');
  includes(result.css.join('\n'), 'color: red !important');
});

test('compiler extracts keyframes used as style value refs', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';
import { createKeyframes } from '@fluentic/style/css';

const enterTransform = createToken('translateY(8px)', 'enter-transform');
const enter = createKeyframes({
  from: {
    opacity: 0,
    transform: enterTransform,
  },
  to: {
    opacity: 1,
    transform: 'none',
  },
});

const panel = style({
  animationName: enter,
  animationDuration: '180ms',
});
`,
    '/tmp/compiler-keyframes.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedStyle');
  includes(result.code, 'createExtractedToken("enter-transform-');
  includes(result.code, 'css: null');
  includes(css, '@keyframes');
  includes(css, 'from{');
  includes(css, 'to{');
  includes(css, 'keyframes-enter');
  includes(css, 'transform: var(--token-enter-transform-');
  includes(css, 'translateY(8px)');
  includes(css, 'animation-name');
});

test('compiler extracts style.keyframes with style function transform', () => {
  const custom = createStyleFn({
    style: null as any,
    selectors: {},
    transform: {
      transform(style: Record<string, unknown>) {
        const result = { ...style };
        if (result.tone === 'brand') {
          delete result.tone;
          result.color = 'blue';
        }
        return result;
      },
    },
  }).style;
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
    importSources: [{
      source: '@fluentic/style',
      name: 'style',
      styleFn: custom,
    }],
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const enter = style.keyframes({
  from: {
    tone: 'brand',
    opacity: 0,
  },
  to: {
    tone: 'brand',
    opacity: 1,
  },
});

const panel = style({
  animationName: enter,
  animationDuration: '180ms',
});
`,
    '/tmp/compiler-style-keyframes.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedStyle');
  includes(result.code, 'css: null');
  includes(result.code, 'css: null');
  includes(css, '@keyframes');
  includes(css, 'from{');
  includes(css, 'to{');
  includes(css, 'color: blue;');
  notIncludes(css, 'tone');
  includes(css, 'animation-name');
});

test('compiler extracts font-face used as style value refs', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createFontFace, fontSrc } from '@fluentic/style/css';
import { MONA_FONT_URL } from './fixtures/font_constants';

const mona = createFontFace({
  src: fontSrc(MONA_FONT_URL, 'woff2'),
  fontWeight: 400,
  fontStyle: 'normal',
  fontDisplay: 'swap',
});

const panel = style({
  fontFamily: mona,
});
`,
    fileURLToPath(new URL('./compiler-font-face.ts', import.meta.url)),
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedStyle');
  includes(result.code, 'key: "font-mona-');
  includes(result.code, 'css: null');
  includes(css, '@font-face');
  includes(css, 'font-mona-');
  includes(css, 'src: url("/fonts/Mona-Sans.woff2") format("woff2")');
  includes(css, 'font-weight: 400;');
  notIncludes(css, 'font-weight: 400px;');
  includes(css, 'font-family');
});

test('compiler rejects font-face src that cannot resolve to a static string', () => {
  const compiler = createCompiler({
    layer: false,
  });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { style } from '@fluentic/style';
import { createFontFace, fontSrc } from '@fluentic/style/css';
import fontUrl from './Mona-Sans.woff2';

const mona = createFontFace({
  src: fontSrc(fontUrl),
});

const panel = style({
  fontFamily: mona,
});
`,
      '/tmp/compiler-font-face-unresolved.ts',
    );
  } catch (err) {
    error = err;
  }

  assertCompileError(error, 'createFontFace descriptors must be statically analyzable');
  assertCompileError(error, 'fontSrc url must be statically analyzable');
});

test('compiler extracts additional at-rule value refs', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import {
  createCounterStyle,
  createFontPaletteValues,
  createPositionTry,
  createProperty,
} from '@fluentic/style/css';

const positionTry = createPositionTry({ insetArea: 'bottom', margin: '8px' });
const counterStyle = createCounterStyle({ system: 'cyclic', symbols: '"*"', suffix: '" "' });
const property = createProperty('--spin-angle', {
  syntax: '"<angle>"',
  inherits: false,
  initialValue: '0deg',
});
const palette = createFontPaletteValues({ fontFamily: 'system-ui', basePalette: 1 });

const one = style({
  positionTryFallbacks: positionTry,
  listStyleType: counterStyle,
  transitionProperty: property,
  fontPalette: palette,
});
`,
    '/tmp/compiler-at-rule-value-refs.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedStyle');
  includes(result.code, 'css: null');
  includes(css, '@position-try');
  includes(css, 'inset-area: bottom;');
  includes(css, '@counter-style');
  includes(css, 'symbols: "*";');
  includes(css, '@property ---spin-angle-');
  includes(css, 'syntax: "<angle>";');
  includes(css, '@font-palette-values');
  includes(css, 'base-palette: 1;');
});

test('runtime builder preserves explicit zero value weight', () => {
  const prioritized = style({
    display: style.weight('flex', 0),
  });

  const item = prioritized[BUILDER_STATE].items[0];
  if (Array.isArray(item) || !('type' in item) || item.type !== BUILDER_TYPE_STYLE) {
    throw new Error('expected runtime style item');
  }

  equal(item.value, 'flex');
  equal(item.weight, 0);
});

test('compiler includes media priority in extracted class hash', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const one = style({ margin: 0 }).media(1, '(max-width: 700px)', {
  color: 'red',
});
const two = style({ margin: 0 }).media(2, '(max-width: 700px)', {
  color: 'red',
});
`,
    '/tmp/compiler-media-priority-class-hash.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const classNames = getCssClassNames(result.css.filter((rule) => rule.includes('@media')));

  equal(classNames.length, 2);
  notEqual(classNames[0], classNames[1]);
});

test('compiler rejects invalid static selector args', () => {
  const compiler = createCompiler({ layer: false });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' }).select('.parent .child', { color: 'blue' });
`,
      '/tmp/compiler-invalid-selector.ts',
    );
  } catch (err: unknown) {
    error = err;
  }

  assertCompileError(error, 'Invalid selector\n\nstyle.select(".parent .child")');
  assertCompileError(error, 'Selector must target the current element only');
});

test('compiler rejects invalid custom selector definitions', () => {
  const custom = createStyleFn({
    style: null as any,
    selectors: {
      invalidState: selector('.parent .child'),
    },
  }).style;
  const compiler = createCompiler({
    layer: false,
    importSources: [{
      source: '@fluentic/style',
      name: 'style',
      styleFn: custom,
    }],
  });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' }).invalidState({ color: 'blue' });
`,
      '/tmp/compiler-invalid-selector-definition.ts',
    );
  } catch (err: unknown) {
    error = err;
  }

  assertCompileError(error, 'Invalid selector definition\n\nstyle.invalidState: ".parent .child"');
  assertCompileError(error, 'Selector must target the current element only');
});

test('compiler can skip build-time selector checks', () => {
  const compiler = createCompiler({ layer: false, checkSelector: false });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' }).select('.parent .child', { color: 'blue' });
`,
    '/tmp/compiler-skip-invalid-selector.ts',
  );

  if (!result) throw new Error('expected compiler transform result');
});

test('compiler force mode rejects unresolved selector args', () => {
  const compiler = createCompiler({ layer: false, checkSelector: 'force' });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { style } from '@fluentic/style';

export function makeRule(selector: string) {
  return style({ color: 'red' }).select(selector, { color: 'blue' });
}
`,
      '/tmp/compiler-force-unresolved-selector.ts',
    );
  } catch (err: unknown) {
    error = err;
  }

  assertCompileError(error, 'Invalid selector\n\nstyle.select(...)');
  assertCompileError(error, 'Selector argument must be statically analyzable');
});

test('compiler rejects media helper calls that cannot resolve to static values', () => {
  const compiler = createCompiler({ layer: false });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { style } from '@fluentic/style';

const Breakpoints = {
  min(value: number) {
    return \`(min-width: \${value}px)\`;
  },
};

const rule = style({ color: 'red' }).media(Breakpoints.min(500), {
  color: 'blue',
});
`,
      '/tmp/compiler-media-helper-call.ts',
    );
  } catch (err: unknown) {
    error = err;
  }

  assertCompileError(error, 'Invalid selector\n\nstyle.media(...)');
  assertCompileError(error, 'Selector argument must be statically analyzable');
});

test('compiler rejects invalid static at-rule selector args', () => {
  const compiler = createCompiler({ layer: false });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' }).media('{ color: blue }', { color: 'blue' });
`,
      '/tmp/compiler-invalid-media-selector.ts',
    );
  } catch (err: unknown) {
    error = err;
  }

  assertCompileError(error, 'Invalid selector\n\nstyle.media("{ color: blue }")');
  assertCompileError(error, 'Media query must not contain "{" or "}"');
});

test('compiler keeps nested StyleData chained methods inside at-rules', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ margin: 0 }).media('(max-width: 700px)', style({
  color: 'red',
}).hover({
  color: 'blue',
}));
`,
    '/tmp/compiler-nested-style-data-at-rule.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '@media (max-width: 700px)');
  includes(css, 'color: red');
  includes(css, 'color: blue');
  includes(css, ':hover');
});

test('compiler extracts createSheet selected style chains under the attached class', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

export const sheet = createSheet([
  style.selector('.third-party-label', { color: 'red' }),
  style.selector('.third-party-button').hover({ color: 'blue' }),
  style.selector('.third-party-panel').media('(max-width: 700px)', { display: 'none' }),
  style.selector('&:has(.third-party-button)', { color: 'green' }),
]);
`,
    '/tmp/compiler-create-sheet.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, ' .third-party-label{color: red}');
  includes(css, ' .third-party-button:hover{color: blue}');
  includes(css, '@media (max-width: 700px)');
  includes(css, ' .third-party-panel{display: none}');
  includes(css, ':has(.third-party-button){color: green}');
});

test('compiler extracts createSheet options for layer and selector specificity', () => {
  const compiler = createCompiler({
    css: {
      debugClassName: true,
      layer: { style: true, sheet: false },
      layerNamespace: 'fluentic',
    },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

export const regular = style({ display: 'block' });
export const weighted = createSheet({ layer: true, specificity: 2 }, [
  style.selector('.third-party-label', { color: 'red' }),
]);
export const plain = createSheet([
  style.selector('.third-party-copy', { color: 'blue' }),
]);
`,
    '/tmp/compiler-create-sheet-options.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedSheet');
  includes(result.code, 'specificity: 2');
  includes(css, '@layer fluentic {');
  notIncludes(css, '@layer fluentic.sheet');
  includes(css, '.sheet-color-red--');
  includes(css, ' .third-party-copy{color: blue}');
  const weightedRule = css.split('\n').find((line) => line.includes('.third-party-label')) ?? '';
  equal((weightedRule.match(/\.sheet-color-red--/g) ?? []).length, 2);
});

test('compiler uses global sheet layering and allows a per-sheet override', () => {
  const compiler = createCompiler({
    css: {
      debugClassName: true,
      layer: { sheet: true },
      layerNamespace: 'css',
    },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

export const layered = createSheet([
  style.selector('.layered', { color: 'red' }),
]);
export const unlayered = createSheet({ layer: false }, [
  style.selector('.unlayered', { color: 'blue' }),
]);
`,
    '/tmp/compiler-create-sheet-global-layer.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');
  const sheetBlock = css;
  notIncludes(css, '@layer css.sheet');

  includes(sheetBlock, '.layered');
  includes(css, '.unlayered');
  includes(css, '.unlayered');
});

test('compiler applies sheetClassNameFormat to extracted selector sheets', () => {
  const compiler = createCompiler({
    layer: false,
    css: {
      debugClassName: true,
      sheetClassNameFormat: 'sheet-[(selector)-](property)[-(value)]--$hash',
    },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

export const sheet = createSheet([
  style.selector('.third-party-label', { color: 'red' }),
]);
`,
    '/tmp/compiler-create-sheet-format.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '.sheet-third-party-label-color-red--');
});

test('compiler extracts createSheet selector arrays under the attached class', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

const contract = style.selector('.third-party-contract');

export const sheet = createSheet([
  contract,
  style.selector(['.third-party-label', '.third-party-copy'], { color: 'red' }),
]);
`,
    '/tmp/compiler-create-sheet-selector-array.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, ' .third-party-label{color: red}');
  includes(css, ' .third-party-copy{color: red}');
});

test('compiler extracts createSheet named selector target calls under the attached class', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

const control = style.selector('.third-party-control');
const arrow = style.selector('.third-party-arrow');

export const sheet = createSheet([
  control({ color: 'red' }),
  arrow.hover({ color: 'blue' }),
]);
`,
    '/tmp/compiler-create-sheet-named-selector-targets.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, ' .third-party-control{color: red}');
  includes(css, ' .third-party-arrow:hover{color: blue}');
});

test('compiler extracts createSheet selector target object members', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

const selectors = {
  control: style.selector('.third-party-control'),
  arrow: style.selector('.third-party-arrow'),
};

export const sheet = createSheet([
  selectors.control({ color: 'red' }),
  selectors.arrow.hover({ color: 'blue' }),
]);
`,
    '/tmp/compiler-create-sheet-selector-object-members.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedSheet');
  includes(css, ' .third-party-control{color: red}');
  includes(css, ' .third-party-arrow:hover{color: blue}');
});

test('compiler extracts createSheet token overrides as an extracted sheet', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

const color = createToken('blue');

export const sheet = createSheet([
  color('red'),
  style.selector('.third-party-label', { color }),
]);
`,
    '/tmp/compiler-create-sheet-token-overrides.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'createExtractedSheet');
  includes(result.code, 'createExtractedToken');
  includes(result.code, "color('red')");
  includes(result.css.join('\n'), ' .third-party-label{color:');
});

test('compiler keeps imported token identity for createSheet overrides of colocated styles', () => {
  const root = createWorkspaceFixture('tmp-sheet-token-');
  const stylesFile = path.join(root, 'Select.style.ts');
  const themesFile = path.join(root, 'themes.ts');

  writeFileSync(
    stylesFile,
    `
import { createTokens, style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

export const selectTokens = createTokens({
  accent: '#2563eb',
});

export const selectSheet = createSheet([
  style.selector('&?.fluentic-select__control', {
    borderColor: selectTokens.accent,
  }),
]);
`,
    'utf8',
  );

  writeFileSync(
    themesFile,
    `
import { createSheet } from '@fluentic/style/css';
import { selectTokens } from './Select.style';

export const roseSheet = createSheet([
  selectTokens.accent('#c0265a'),
]);
`,
    'utf8',
  );

  const compiler = createCompiler({ layer: false });
  const stylesResult = compiler.transform(readFileSync(stylesFile, 'utf8'), stylesFile);
  const themesResult = compiler.transform(readFileSync(themesFile, 'utf8'), themesFile);

  if (!stylesResult) throw new Error('expected styles compiler transform result');
  if (!themesResult) throw new Error('expected themes compiler transform result');

  const styleTokenVar = stylesResult.css.join('\n').match(/var\((--token-selectTokens--accent-[^,)]+)/)?.[1];
  const themeTokenVar = stylesResult.code.match(/(--token-selectTokens--accent-[^"`]+)/)?.[1];
  includes(themesResult.code, "selectTokens.accent('#c0265a')");

  if (!styleTokenVar) {
    throw new Error(`expected selector CSS to use the named select token in ${stylesResult.css.join('\n')}`);
  }

  if (!themeTokenVar) {
    throw new Error(`expected sheet override to use the named select token in ${themesResult.code}`);
  }

  equal(themeTokenVar, styleTokenVar);
});

test('compiler remounts reusable style fragments in createSheet and keeps the fragment usable directly', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { createSheet } from '@fluentic/style/css';

const hoverTone = style().hover({ color: 'blue' });

export const direct = hoverTone;
export const sheet = createSheet([
  style.selector('.third-party-button', hoverTone),
]);
`,
    '/tmp/compiler-create-sheet-reused-fragment.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, ':hover{color: blue}');
  includes(css, ' .third-party-button:hover{color: blue}');
});

test('compiler extracts token values as css variables', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';

const token = createToken('blue');
const styles = {
  container: style.slot({
    backgroundColor: token,
  }),
};
`,
    '/tmp/compiler-token-variable.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedSlot');
  includes(result.code, 'createExtractedToken');
  includes(result.code, '[1, "--token-');
  includes(result.code, 'createExtractedToken(');
  includes(css, 'background-color: var(--token-');
  notIncludes(css, 'var(--var-');
  includes(css, ', blue)');
});

test('compiler parses createValues pipe and semicolon labels', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import { createValues, style } from '@fluentic/style';

const color = createValues([
  '#ffffff | Surface',
  '#111827; Text',
]);
const space = createValues(Number, [
  '8 | sm',
  '12; md',
]);

export const box = style({
  backgroundColor: color('#ffffff | Surface'),
  color: color('#111827; Text'),
  padding: space('8 | sm'),
  margin: space('12; md'),
});
`,
    '/tmp/compiler-create-values-labels.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, ', #ffffff)');
  includes(css, ', #111827)');
  includes(css, ', 8)');
  includes(css, ', 12)');
  notIncludes(css, '| Surface');
  notIncludes(css, '; Text');
  notIncludes(css, '| sm');
  notIncludes(css, '; md');
});

test('compiler extracts traceable plain constants as literal css values', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { palette, spacing } from './fixtures/shared';

const size = {
  buttonMinWidth: 112,
};

const button = style.slot({
  color: palette.accentHover,
  minWidth: size.buttonMinWidth,
  padding: \`\${spacing.md}px \${spacing.sm}px\`,
});
`,
    fileURLToPath(new URL('./constant-style-entry.ts', import.meta.url)),
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'color: #1d4ed8');
  includes(css, 'min-width: 112px');
  includes(css, 'padding: 12px 8px');
  notIncludes(css, 'var(--var-');
  notIncludes(result.code, '[1, "--var-');
});

test('compiler preserves scope token provider values', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';

const token = createToken('blue');
const styles = {
  container: style.slot({
    backgroundColor: token,
  }),
};
const scope = style.scope([
  token('red'),
  token('green'),
  styles.container({
    color: 'white',
  }),
]);
`,
    '/tmp/compiler-scope-token-provider.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'createExtractedScope');
  includes(result.code, 'const scope = createExtractedScope');
  includes(result.code, 'createExtractedToken');
  includes(result.code, "token('green')");
  notIncludes(result.code, '("red")');
  notIncludes(result.code, 'withTokens');
  notIncludes(result.code, "createExtractedScope([token('red')");
});

test('compiler honors configured token variable prefix', () => {
  const compiler = createCompiler({
    layer: false,
    css: {
      debugClassName: true,
      tokenNameFormat: 'custom-token[-(name)]-$hash',
    },
  });
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';

const token = createToken('blue');
const styles = {
  container: style.slot({
    backgroundColor: token,
  }),
};
`,
    '/tmp/compiler-custom-token-prefix.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, '[1, "--custom-token-');
  includes(css, 'background-color: var(--custom-token-');
  notIncludes(css, 'var(--var-');
});

test('compiler uses direct token variables for token values', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const filePath = '/tmp/compiler-token-local-variable.ts';
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';

const token = createToken('blue');
const styles = {
  container: style.slot({
    backgroundColor: token,
  }),
};
`,
    filePath,
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');
  const match = css.match(/background-color: var\((--token-[^,]+), blue\)/);

  if (!match) throw new Error('expected direct token variable');

  includes(result.code, `[1, "${match[1]}", token`);
});

test('compiler extracts static siblings when a style object has a dynamic value', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import bg from './bg.png';

const rule = style({
  backgroundColor: 'coral',
  backgroundImage: 'url(' + bg + ')',
});
`,
    '/tmp/compiler-dynamic-style-value.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'const rule = createExtractedStyle');
  includes(result.code, 'createExtractedStyle');
  includes(result.code, 'bg from');
  includes(result.code, "'url(' + bg + ')'");
  includes(result.code, '[1, "--var-');
  notIncludes(result.code, 'const _fluenticStyle');
  notIncludes(result.code, 'withTokens');
  notIncludes(result.code, 'createExtractedToken');
  includes(css, 'background-color: coral');
  includes(css, 'background-image: var(--var-');
});

test('compiler hoists inline dynamic extracted style with token binding', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

export function Card({ color }) {
  return style({
    color,
    backgroundColor: 'white',
  });
}
`,
    '/tmp/compiler-inline-dynamic-style.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'withTokens');
  includes(result.code, 'const _fluenticToken = createExtractedToken(');
  includes(result.code, 'const _fluenticStyle = createExtractedStyle(');
  includes(result.code, 'return withTokens(_fluenticStyle, [_fluenticToken(color)]);');
  notIncludes(result.code, '/tmp/compiler-inline-dynamic-style.tsx:runtime');
  includes(css, 'color: var(--var-');
  includes(css, 'background-color: white');
});

test('compiler preserves merged extracted runtime values when hoisting after actual top-level deps', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const compact = !!window.compact;
const density = compact ? 8 : 12;
const dynamicStyle = style({
  gap: density,
  padding: density * 2,
});

export function Card({ color }) {
  return style({
    color,
    backgroundColor: 'white',
  }).merge(dynamicStyle);
}
`,
    '/tmp/compiler-hoisted-merged-runtime-values.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  const densityIndex = result.code.indexOf('const density =');
  const mergedStyleIndex = result.code.indexOf('const _fluenticStyle');

  notIncludes(result.code, '[object Object]');
  includes(result.code, '[1, "--var-');
  includes(result.code, 'density, 1]');
  includes(result.code, 'density * 2, 1]');
  includes(result.code, 'withTokens(_fluenticStyle');
  includes(result.code, '_fluenticToken(color)');

  if (densityIndex === -1 || mergedStyleIndex === -1 || densityIndex > mergedStyleIndex) {
    throw new Error('expected merged hoist after its density dependency');
  }
});

test('compiler hoists inline dynamic extracted slot with token binding', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

export function useSlot(color) {
  return style.slot({
    color,
    backgroundColor: 'white',
  });
}
`,
    '/tmp/compiler-inline-dynamic-slot.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'withTokens');
  includes(result.code, 'const _fluenticToken = createExtractedToken(');
  includes(result.code, 'const _fluenticStyle = createExtractedSlot(');
  includes(result.code, 'return withTokens(_fluenticStyle, [_fluenticToken(color)]);');
  includes(css, 'color: var(--var-');
  includes(css, 'background-color: white');
});

test('compiler hoists scope token providers and dynamic scope values with token bindings', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { createToken, style } from '@fluentic/style';

const accent = createToken('blue');
const styles = {
  root: style.slot({
    backgroundColor: accent,
  }),
};

export function Card({ color }) {
  return style.scope([
    accent('green'),
    styles.root({
      color,
    }),
  ]);
}
`,
    '/tmp/compiler-scope-hoist-token-bindings.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedScope');
  includes(result.code, 'createExtractedToken');
  includes(result.code, 'withTokens');
  includes(result.code, "accent('green')");
  includes(result.code, '_fluenticToken(color)');
  includes(result.code, '[1, "--var-');
  notIncludes(result.code, 'return style.scope');
  includes(css, 'color: var(--var-');
});

test('compiler can disable extracted style hoisting', () => {
  const compiler = createCompiler({
    hoist: false,
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

export function Card({ color }) {
  return style({
    color,
    backgroundColor: 'white',
  });
}
`,
    '/tmp/compiler-inline-dynamic-style-no-hoist.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'return createExtractedStyle(');
  notIncludes(result.code, 'withTokens');
  notIncludes(result.code, 'const _fluenticStyle');
});

test('compiler extracts spread style.raw and style.plain objects', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
import { style, createToken } from '@fluentic/style';

const color = createToken('blue');
const base = style.raw({
  display: 'flex',
  backgroundColor: color,
});
const layout = style.plain({
  gap: 12,
  minHeight: '100vh',
});

export const styles = {
  container: style.slot({
    ...base,
    ...layout,
    color: 'red',
  }),
};
`,
    '/tmp/compiler-raw-plain-spread.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(result.code, 'createExtractedSlot');
  includes(css, 'display: flex');
  includes(css, 'background-color: var(--token-');
  includes(css, 'gap: 12px');
  includes(css, 'min-height: 100vh');
  includes(css, 'color: red');
  notIncludes(result.code, 'style.raw');
  notIncludes(result.code, 'style.plain');
  notIncludes(result.code, ' style ');
});

test('compiler extracts imported style.raw and style.plain objects', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';
import { importedPlainBase, importedRawBase } from './fixtures/raw_plain';

export const styles = {
  container: style.slot({
    ...importedRawBase,
    ...importedPlainBase,
    color: 'red',
  }),
};
`,
    fileURLToPath(new URL('./raw-plain-entry.ts', import.meta.url)),
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'background-color: #f8fafc');
  includes(css, 'padding: 12px');
  includes(css, 'display: flex');
  includes(css, 'gap: 8px');
  includes(css, 'color: red');
});

test('scope parent selectors use configured target prefix in production mode', () => {
  const scopeTargetPrefix = 'scope-';
  const compiler = createCompiler({
    layer: false,
    css: {
      debugClassName: false,
      scopeTargetPrefix,
    },
  });

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = {
  container: style.slot({ color: 'black' }),
};

const scope = style.scope().hover([
  styles.container({ color: 'red' }),
]);
`,
    '/tmp/compiler-scope-parent-selector-prod.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(css, '.' + scopeTargetPrefix);
  notIncludes(css, '~');
});

test('compiler resolves cross-file constants slots and scoped overrides', () => {
  const slotsFilePath = testDir + 'fixtures/slots.ts';
  const slotsCode = readFileSync(slotsFilePath, 'utf8');
  const slotsResult = createCompiler({ layer: false, css: { classNamePrefix: 't' } }).transform(
    slotsCode,
    slotsFilePath,
  );
  if (!slotsResult) throw new Error('expected slots compiler transform result');

  const importedSlotIds = getCallStringArgs(slotsResult.code, 'createExtractedSlot');

  const filePath = testDir + 'fixtures/component.ts';
  const code = readFileSync(filePath, 'utf8');
  const compiler = createCompiler({ css: { classNamePrefix: 't' } });
  const result = compiler.transform(code, filePath);

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'createExtractedStyle');
  includes(result.code, 'createExtractedSlot');
  includes(result.code, 'createExtractedScope');
  includes(result.code, 'compactScope');
  includes(result.code, 'objectScope');
  includes(result.code, `[4, "${importedSlotIds[0]}",`);
  includes(result.code, `[4, "${importedSlotIds[1]}",`);

  const css = result.css.join('\n');

  includes(css, '.');
  includes(css, '@media (max-width: 700px)');
  includes(css, '@media (max-width: 600px)');
  includes(css, 'color: #111827');
  includes(css, 'color: #2563eb');
  includes(css, 'color: #1d4ed8');
  includes(css, 'display: block');
});

test('compiler wraps extracted css in layers by default', () => {
  const compiler = createCompiler();
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' });
`,
    '/tmp/compiler-layer-default.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '@layer css, css.important;');
  includes(css, '@layer css {');
  equal(countOccurrences(css, '@layer css {'), 1);
  includes(css, 'color: red');
});

test('compiler preserves side effect imports during extraction', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import './global.css';
import { style } from '@fluentic/style';

const rule = style({ color: 'red' });
`,
    '/tmp/compiler-side-effect-import.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, "import './global.css';");
  includes(result.css.join('\n'), 'color: red');
});

test('plugin filter include can opt node_modules packages into transform', () => {
  const code = `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' });
`;
  const nodeModuleId = '/tmp/project/node_modules/@acme/ui/button.tsx';

  equal(createTransformFilter()(nodeModuleId), false);

  const filter = createTransformFilter({
    include: ['**/node_modules/@acme/ui/**/*.{ts,tsx}'],
  });

  equal(filter(nodeModuleId), true);
  equal(filter('/tmp/project/node_modules/@acme/ui/nested/card.ts'), true);
  equal(filter('/tmp/project/node_modules/@acme/ui/nested/card.js'), false);

  const included = createCompiler({
    layer: false,
  }).transform(code, nodeModuleId);

  if (!included) throw new Error('expected explicit include to transform node_modules package');

  includes(included.css.join('\n'), 'color: red');

  const excludedFilter = createTransformFilter({
    include: ['**/node_modules/@acme/ui/**/*.{ts,tsx}'],
    exclude: ['**/node_modules/@acme/ui/button.tsx'],
  });

  equal(excludedFilter(nodeModuleId), false);
  equal(excludedFilter('/tmp/project/node_modules/@acme/ui/card.tsx'), true);
});

test('vite plugin leaves style calls for runtime css mode', async () => {
  const plugin = viteStylePlugin({ extract: false } as any) as any;
  plugin.configResolved({ command: 'serve', root: '/tmp' });
  const source =
    `import { style } from '@fluentic/style';\nexport const styles = { root: style.slot({ color: 'red' }) };`;
  const result = await plugin.transform.handler.call({}, source, '/tmp/runtime-mode.ts');

  equal(typeof result?.code, 'string');
  notIncludes(result.code, 'virtual:fluentic-style');
  includes(result.code, 'style.slot');
  notIncludes(result.code, 'createExtractedSlot');
  equal(Array.isArray(result.map?.sources), true);
});

test('vite plugin extracts style calls for extracted css mode', async () => {
  const plugin = viteStylePlugin({ extract: true } as any) as any;
  plugin.configResolved({ command: 'build', root: '/tmp', plugins: [{ name: 'vite:css-post', transform() {} }] });
  const source =
    `import { style } from '@fluentic/style';\nexport const styles = { root: style.slot({ color: 'red' }) };`;
  const result = await plugin.transform.handler.call({}, source, '/tmp/extracted-mode.ts');

  equal(typeof result?.code, 'string');
  includes(result.code, 'createExtractedSlot');
});

test('vite plugin imports runtime once from html entry', () => {
  const plugin = viteStylePlugin() as any;
  const tags = plugin.transformIndexHtml.handler();

  equal(plugin.transformIndexHtml.order, 'pre');
  equal(tags.length, 1);
  equal(tags[0].tag, 'script');
  equal(tags[0].attrs.type, 'module');
  equal(tags[0].children, 'import "virtual:fluentic-style";');
  equal(tags[0].injectTo, 'head-prepend');
});

test('cssOutput skips empty options and resolves explicit processing requests', async () => {
  const css = '/* untouched */ .demo { user-select: none; }';
  for (const options of [undefined, {}, { minify: false }, { vendorPrefixes: false }, { lightningcss: {} }]) {
    equal(await transformCssOutput(css, options, 'test.css'), css);
  }
  equal(await transformCssOutput(css, { minify: true }, 'test.css'), '.demo{user-select:none}');
  for (const targets of ['defaults', ['last 2 Chrome versions']]) {
    includes(await transformCssOutput(css, { targets }, 'test.css'), 'user-select: none');
  }
});

test('plugin cssOutput transforms final css with lightningcss', async () => {
  const css = '.x{user-select: none}';

  const prefixed = await transformCssOutput(
    css,
    { targets: { safari: 8 << 16 } },
    'test.css',
  );

  includes(prefixed, '-webkit-user-select: none');
  includes(prefixed, 'user-select: none');

  const unprefixed = await transformCssOutput(
    css,
    { targets: { safari: 8 << 16 }, vendorPrefixes: false },
    'test.css',
  );

  notIncludes(unprefixed, '-webkit-user-select');
  includes(unprefixed, 'user-select: none');
});

test('next dev css link is appended after layout children', () => {
  const result = injectDevCssLink(
    `
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
      <StyleDev />
    </html>
  );
}
`,
    'http://127.0.0.1:4180/__fluentic/dev.css',
  );

  before(result, '<StyleDev />', 'data-fluentic-style-rsc-dev-link');
});

test('next dev loader uses rsc debug payload transport', async () => {
  let extractCalls = 0;
  let debugRscCalls = 0;
  const compilerId = 'next-dev-client-test';

  nextRegistry.setEntry(compilerId, {
    compiler: {
      compileExtract(args: { code: string; filePath: string; sourcemap: unknown; }) {
        extractCalls++;
        equal(args.filePath, '/tmp/project/app/client.tsx');

        return {
          code: 'export const ok = true;',
          rules: [{ key: 'test', css: '.test{}' }],
          sourcemap: null,
        };
      },
      compileDebugRSC() {
        debugRscCalls++;

        return {
          code: 'export const ok = true;',
          css: '.test{}',
          rules: [{ key: 'test', css: '.test{}' }],
          sourcemap: null,
        };
      },
    },
    configHash: 'hash',
    cssCache: {
      setFileCss() {},
    },
    cssEntryImportPath: '@fluentic/style/plugin/nextjs/bundle.css',
    dev: true,
    devCssHref: null,
    filter: () => true,
    isServer: false,
  });

  const result = await new Promise<{ code: string; map: unknown; }>((resolve, reject) => {
    const context = {
      async() {
        return (err: Error | null, code: string, map: unknown) => {
          if (err) reject(err);
          else resolve({ code, map });
        };
      },
      getOptions() {
        return { compilerId };
      },
      resourcePath: '/tmp/project/app/client.tsx',
      rootContext: '/tmp/project',
    };

    nextLoader.call(context as any, 'import { style } from "@fluentic/style";', null as any);
  });

  equal(extractCalls, 0);
  equal(debugRscCalls, 1);
  includes(result.code, 'export const ok = true;');
});

test('next dev loader keeps precollect css from the server graph', async () => {
  const writes: Array<{ filePath: string; rules: Array<{ className: string; css: string; }>; }> = [];

  async function runNextDevLoader(args: { compilerId: string; isServer: boolean; }) {
    nextRegistry.setEntry(args.compilerId, {
      compiler: {
        compileExtract() {
          throw new Error('dev loader should not use extracted mode');
        },
        compileDebugRSC() {
          return {
            code: 'export const ok = true;',
            css: args.isServer ? '.server{}' : '.client{}',
            rules: [{
              className: args.isServer ? 'server' : 'client',
              css: args.isServer ? '.server{}' : '.client{}',
            }],
            sourcemap: null,
          };
        },
      },
      configHash: 'hash',
      cssCache: {
        setFileCss(item: { filePath: string; rules: Array<{ className: string; css: string; }>; }) {
          writes.push({
            filePath: item.filePath,
            rules: item.rules,
          });
        },
      },
      cssEntryImportPath: '@fluentic/style/plugin/nextjs/bundle.css',
      dev: true,
      devCssHref: null,
      filter: () => true,
      isServer: args.isServer,
    });

    await new Promise<{ code: string; map: unknown; }>((resolve, reject) => {
      const context = {
        async() {
          return (err: Error | null, code: string, map: unknown) => {
            if (err) reject(err);
            else resolve({ code, map });
          };
        },
        getOptions() {
          return { compilerId: args.compilerId };
        },
        resourcePath: '/tmp/project/app/page.tsx',
        rootContext: '/tmp/project',
      };

      nextLoader.call(context as any, 'import { style } from "@fluentic/style";', null as any);
    });
  }

  await runNextDevLoader({ compilerId: 'next-dev-server-precollect-test', isServer: true });
  await runNextDevLoader({ compilerId: 'next-dev-client-precollect-test', isServer: false });

  equal(writes.length, 1);
  equal(writes[0]?.rules[0]?.className, 'server');
});

test('rsc dev extracted css uses runtime debug hash length', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: '/tmp/project',
    cacheDir: testDir + '.test-cache',
    options: {
      css: {
        debugClassName: true,
        layer: false,
      },
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
import { style } from "@fluentic/style";

export const shell = style({
  width: "shell",
  display: "flex",
  backgroundColor: "paper",
});
`,
    filePath: '/tmp/project/lib/styles.ts',
    sourcemap: null,
  });

  const classNames = result?.rules.map((rule) => rule.className) ?? [];

  deepEqual(
    classNames.map((className) => className.match(/--([a-z0-9]+)$/)?.[1]?.length),
    [5, 5, 5],
  );
  includes(classNames.join(' '), 'width-shell--');
  includes(classNames.join(' '), 'display-flex--');
  includes(classNames.join(' '), 'background-color-paper--');
});

test('rsc dev class name extraction keeps class token local callsites', () => {
  const transform = classNameTransform({
    transform(className: string) {
      if (className === 'flex') return { display: 'flex' };
      return {};
    },
  });
  const { className: cx } = createClassNameFn({ selectors: {}, transform });
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: '/tmp/project',
    cacheDir: testDir + '.test-cache',
    options: {
      css: {
        debugClassName: true,
        layer: false,
      },
      importSources: [{
        source: './style-fn',
        name: 'cx',
        styleFn: cx,
      }],
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
import { cx } from './style-fn';

export const a = cx('flex');
export const b = cx('flex');
`,
    filePath: '/tmp/project/lib/styles.ts',
    sourcemap: null,
  });

  const classNames = result?.rules.map((rule) => rule.className) ?? [];

  equal(classNames.length, 2);
  includes(classNames[0] ?? '', 'flex--');
  includes(classNames[1] ?? '', 'flex--');
  notEqual(classNames[0], classNames[1]);
});

test('rsc dev class name extraction does not local-var wrap token utilities', () => {
  const colors = createNamedTokens('test.color', {
    paper: '#fffbfa',
  });
  const transform = classNameTransform({
    transform(className: string) {
      if (className === 'bg-paper') return { backgroundColor: colors.paper };
      return {};
    },
  });
  const { className: cx } = createClassNameFn({ selectors: {}, transform });
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: '/tmp/project',
    cacheDir: testDir + '.test-cache',
    options: {
      css: {
        debugClassName: true,
        layer: false,
      },
      importSources: [{
        source: './style-fn',
        name: 'cx',
        styleFn: cx,
      }],
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
import { cx } from './style-fn';

export const page = cx('bg-paper');
`,
    filePath: '/tmp/project/lib/styles.ts',
    sourcemap: null,
  });
  const rule = result?.rules.find((item) => item.className.startsWith('bg-paper--'));

  if (!rule) throw new Error('expected bg-paper rule');
  includes(rule.css, 'var(--token-test-color-paper');
  notIncludes(rule.css, 'var(--var-');
});

test('rsc dev css precollect includes imported createValues token rules', () => {
  const root = createWorkspaceFixture('tmp-rsc-dev-create-values-');
  const themeFile = path.join(root, 'theme.ts');
  const stylesFile = path.join(root, 'card.styles.ts');

  writeFileSync(
    themeFile,
    `
import { createValues } from '@fluentic/style';

export const color = createValues([
  '#ffffff | Canvas',
  '#e4ebfb | Border',
]);
`,
    'utf8',
  );

  const compiler = createPluginCompiler({
    dev: true,
    projectDir: root,
    cacheDir: root + '.test-cache',
    options: {
      css: {
        debugClassName: true,
        layer: false,
      },
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
import { style } from '@fluentic/style';
import { color } from './theme';

export const card = style({
  backgroundColor: color('#ffffff | Canvas'),
  border: '1px solid',
  borderColor: color('#e4ebfb | Border'),
});
`,
    filePath: stylesFile,
    sourcemap: null,
  });

  if (!result) throw new Error('expected rsc dev transform result');

  const css = result.rules.map((rule) => rule.css).join('\n');
  const backgroundVar = result.code.match(/"backgroundColor": "(--var-[^"]+)"/)?.[1];
  const borderVar = result.code.match(/"borderColor": "(--var-[^"]+)"/)?.[1];

  includes(css, 'border: 1px solid');
  includes(css, 'background-color: var(--token-');
  includes(css, 'border-color: var(--token-');
  if (!backgroundVar || !borderVar) throw new Error('expected debug css variables');
  notIncludes(css, backgroundVar);
  notIncludes(css, borderVar);
});

test('compiler extracts imported createValues through tsconfig path aliases', () => {
  const root = createWorkspaceFixture('tmp-tsconfig-create-values-');
  const themeFile = path.join(root, 'src/styles/theme.ts');
  const stylesFile = path.join(root, 'src/features/home/card.styles.ts');

  writeFileSync(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
    'utf8',
  );
  mkdirSync(path.dirname(themeFile), { recursive: true });
  mkdirSync(path.dirname(stylesFile), { recursive: true });
  writeFileSync(
    themeFile,
    `
import { createValues } from '@fluentic/style';

export const color = createValues(['#ffffff | Canvas']);
`,
    'utf8',
  );

  const compiler = createPluginCompiler({
    dev: false,
    projectDir: root,
    cacheDir: root + '.test-cache',
    options: { css: { debugClassName: true, layer: false } },
    runtimeMode: CompilerRuntimeMode.RscProd,
  });
  const result = compiler.compiler.compileExtract({
    code: `
import { style } from '@fluentic/style';
import { color } from '@/styles/theme';

export const card = style({ backgroundColor: color('#ffffff | Canvas') });
`,
    filePath: stylesFile,
    sourcemap: null,
  });

  if (!result) throw new Error('expected extracted transform result');
  notIncludes(result.code, 'createExtractedToken(');
  includes(result.code, `color('#ffffff | Canvas')`);
});

test('rsc dev css precollect includes imported createValues from theme modules with named tokens', () => {
  const root = createWorkspaceFixture('tmp-rsc-dev-theme-module-');
  const themeFile = path.join(root, 'theme.ts');
  const stylesFile = path.join(root, 'pricing.styles.ts');

  writeFileSync(
    themeFile,
    `
import { createTheme, createValues } from '@fluentic/style';
import { createNamedTokens } from '@fluentic/style/dialect';

export const color = createValues([
  '#ffffff | Canvas',
  '#e4ebfb | Border',
]);

export const tokens = createNamedTokens('sympl.theme', {
  color: {
    canvas: '#ffffff',
    wave1: '#eaf1ff',
    wave2: '#f7faff',
  },
});

export const lightTheme = createTheme([
  tokens.color.canvas('#ffffff'),
  color('#ffffff | Canvas', '#ffffff'),
  color('#e4ebfb | Border', '#e4e9f7'),
]);
`,
    'utf8',
  );

  const compiler = createPluginCompiler({
    dev: true,
    projectDir: root,
    cacheDir: root + '.test-cache',
    options: {
      css: {
        debugClassName: true,
        layer: false,
      },
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
import { getToken, style } from '@fluentic/style';
import { color, tokens } from './theme';

export const featureCard = style({
  backgroundColor: color('#ffffff | Canvas'),
  border: '1px solid',
  borderColor: color('#e4ebfb | Border'),
});

export const priceCard = style({
  background: \`linear-gradient(180deg, \${getToken(tokens.color.wave2)}, \${getToken(tokens.color.wave1)})\`,
});
`,
    filePath: stylesFile,
    sourcemap: null,
  });

  if (!result) throw new Error('expected rsc dev transform result');

  const css = result.rules.map((rule) => rule.css).join('\n');

  includes(css, 'border: 1px solid');
  includes(css, 'background-color: var(--token-');
  includes(css, 'border-color: var(--token-');
  includes(css, 'background: linear-gradient(180deg, var(--token-sympl-theme-color-wave2');
});

test('next turbopack dev loader uses rsc runtime for explicit getClassName calls', async () => {
  const compilerId = 'nextjs:turbopack-explicit-get-class-name-test';

  nextRegistry.setEntry(compilerId, {
    compiler: {
      compileExtract() {
        throw new Error('dev loader should not use extracted mode');
      },
      compileDebugRSC() {
        return {
          code: 'import { getClassName } from "@fluentic/style/entry/rsc-dev";\nexport const ok = getClassName;',
          css: '',
          rules: [],
          sourcemap: null,
        };
      },
    },
    configHash: 'hash',
    cssCache: null,
    cssEntryImportPath: '@fluentic/style/plugin/nextjs/bundle.css',
    dev: true,
    devCssHref: null,
    filter: () => true,
    isServer: false,
  });

  const result = await new Promise<{ code: string; map: unknown; }>((resolve, reject) => {
    const context = {
      async() {
        return (err: Error | null, code: string, map: unknown) => {
          if (err) reject(err);
          else resolve({ code, map });
        };
      },
      getOptions() {
        return {
          compilerId,
          isServer: false,
        };
      },
      resourcePath: '/tmp/project/lib/Chrome.tsx',
      rootContext: '/tmp/project',
    };

    nextLoader.call(context as any, 'import { getClassName } from "@fluentic/style";', null as any);
  });

  includes(result.code, 'from "@fluentic/style/entry/rsc-dev"');
  notIncludes(result.code, 'from "@fluentic/style/entry/dev"');
});

test('next turbopack loader options stay serializable with custom importSources', () => {
  const transform = classNameTransform({
    transform(className: string) {
      if (className === 'text-red') return { color: 'red' };
      return {};
    },
  });
  const { className: cx } = createClassNameFn({
    selectors: { hover: selector(':hover') },
    transform,
  });

  const config = nextStylePlugin({}, {
    importSources: [{
      source: './style',
      name: 'cx',
      styleFn: cx,
    }, {
      root: '/project',
      file: ['style.ts'],
      name: 'ui',
      styleFn: createStyleFn({ selectors: {} }).style,
    }],
  })('phase-production-build' as never, { defaultConfig: {} });

  if (config && typeof (config as { then?: unknown; }).then === 'function') {
    throw new Error('expected sync config');
  }

  const loader = (config as any).turbopack.rules['*.ts'].loaders[0];

  equal(isSerializablePlainValue(loader.options), true);
  equal(JSON.stringify(loader.options).includes('styleFn'), false);
  includes(JSON.stringify(loader.options), '"root":"/project"');
  includes(JSON.stringify(loader.options), '"file":["style.ts"]');
});

function isSerializablePlainValue(value: unknown): boolean {
  if (value === null) return true;

  switch (typeof value) {
    case 'string':
    case 'number':
    case 'boolean':
      return true;
    case 'undefined':
    case 'function':
    case 'symbol':
    case 'bigint':
      return false;
  }

  if (Array.isArray(value)) {
    return value.every(isSerializablePlainValue);
  }

  if (Object.getPrototypeOf(value) !== Object.prototype) return false;

  return Object.values(value).every(isSerializablePlainValue);
}

test('webpack plugin prepends runtime to existing entries', () => {
  const runtime = '/tmp/fluentic-style/webpack-runtime.js';

  deepEqual(
    prependWebpackRuntimeEntry({
      app: { import: ['/tmp/app/src/main.tsx'] },
      admin: { import: ['/tmp/app/src/admin.tsx'] },
    }, runtime),
    {
      app: { import: [runtime, '/tmp/app/src/main.tsx'] },
      admin: { import: [runtime, '/tmp/app/src/admin.tsx'] },
    },
  );
  deepEqual(
    prependWebpackRuntimeEntry({
      app: { import: [runtime, '/tmp/app/src/main.tsx'] },
    }, runtime),
    {
      app: { import: [runtime, '/tmp/app/src/main.tsx'] },
    },
  );
});

test('webpack runtime module can publish rspack sidecar url', () => {
  const source = createWebpackRuntimeModuleSource(false, null, {
    runtimeImportPath: '@fluentic/style/entry/dev',
    sidecarUrl: 'http://127.0.0.1:4321',
  });

  includes(source, `import "@fluentic/style/entry/dev";`);
  includes(source, `globalThis[Symbol.for("FLUENTIC_STYLE_SIDECAR_URL")] = "http://127.0.0.1:4321";`);
});

test('plugin compiler rewrites root runtime imports but preserves plugin jsx runtime imports', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {},
    runtimeMode: CompilerRuntimeMode.Dev,
  });

  const result = compiler.transform(
    [
      'import { style } from "@fluentic/style";',
      'import { jsx } from "@fluentic/style/plugin/jsx/jsx-runtime";',
      'export const value = jsx("div", { css: style({ color: "red" }) });',
    ].join('\n'),
    '/project/src/App.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/entry/dev');
  includes(result.code, '@fluentic/style/plugin/jsx/jsx-runtime');
  notIncludes(result.code, 'from "@fluentic/style"');
  notIncludes(result.code, '@fluentic/style/entry/dev/jsx-runtime');
});

test('compiler lowers intrinsic jsx css prop through solid adapter preset', () => {
  const compiler = createCompiler({
    cssProp: CssPropPresets.Solid,
    layer: false,
  });

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = { root: style({ color: 'red' }) };
const view = <div {...props} class="base" style={styleObj} css={styles.root} data-id="x" />;
const component = <Button css={styles.root} />;
`,
    '/tmp/compiler-jsx-css-prop-solid.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, 'mergeJsxProps');
  includes(result.code, '@fluentic/style/adapter/solid');
  includes(result.code, '_fluenticMergeJsxProps([props,');
  includes(result.code, 'class: "base"');
  includes(result.code, 'style: styleObj');
  includes(result.code, 'css: styles.root');
  includes(result.code, '<Button css={styles.root} />');
  includes(result.css.join('\n'), 'color: red');
});

test('plugin compiler rewrites jsx css prop adapter imports through runtime mode', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {
      cssProp: CssPropPresets.Solid,
    },
    runtimeMode: CompilerRuntimeMode.Dev,
  });

  const result = compiler.transform(
    `
import { style } from "@fluentic/style";

const styles = { root: style({ color: "red" }) };
export const value = <div css={styles.root} />;
`,
    '/project/src/App.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/entry/dev/adapter/solid');
  notIncludes(result.code, '@fluentic/style/adapter/solid');
});

test('compiler lowers intrinsic jsx css prop through preact adapter preset', () => {
  const compiler = createCompiler({
    cssProp: CssPropPresets.Preact,
    layer: false,
  });

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = { root: style({ color: 'red' }) };
const view = <div {...props} class="base" style={styleObj} css={styles.root} data-id="x" />;
const component = <Button css={styles.root} />;
`,
    '/tmp/compiler-jsx-css-prop-preact.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, 'mergeJsxProps');
  includes(result.code, '@fluentic/style/adapter/preact');
  includes(result.code, '_fluenticMergeJsxProps([props,');
  includes(result.code, 'class: "base"');
  includes(result.code, 'style: styleObj');
  includes(result.code, 'css: styles.root');
  includes(result.code, '<Button css={styles.root} />');
  includes(result.css.join('\n'), 'color: red');
});

test('plugin compiler rewrites preact jsx css prop adapter imports through runtime mode', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {
      cssProp: CssPropPresets.Preact,
    },
    runtimeMode: CompilerRuntimeMode.Dev,
  });

  const result = compiler.transform(
    `
import { style } from "@fluentic/style";

const styles = { root: style({ color: "red" }) };
export const value = <div css={styles.root} />;
`,
    '/project/src/App.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/entry/dev/adapter/preact');
  notIncludes(result.code, '@fluentic/style/adapter/preact');
});

test('compiler lowers intrinsic jsx css prop through react adapter preset', () => {
  const compiler = createCompiler({
    cssProp: CssPropPresets.React,
    layer: false,
  });

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = { root: style({ color: 'red' }) };
const view = <div className="base" css={styles.root} />;
`,
    '/tmp/compiler-jsx-css-prop-react.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/adapter/react');
  includes(result.code, 'className: "base"');
  includes(result.code, 'css: styles.root');
});

test('compiler keeps jsx key outside lowered react css prop spread', () => {
  const compiler = createCompiler({
    cssProp: CssPropPresets.React,
    layer: false,
  });

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = { card: style({ color: 'red' }) };
const view = items.map((item) => (
  <article key={item.id} className="base" css={styles.card}>
    {item.title}
  </article>
));
`,
    '/tmp/compiler-jsx-css-prop-react-key.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '<article key={item.id} {..._fluenticMergeJsxProps([');
  includes(result.code, 'className: "base"');
  includes(result.code, 'css: styles.card');
  notIncludes(result.code, 'key: item.id');
});

test('compiler hoists jsx key before spreads so react keeps list identity', () => {
  const compiler = createCompiler({
    cssProp: CssPropPresets.React,
    layer: false,
  });

  const result = compiler.transform(
    `
const props = { className: 'card' };
const view = items.map((item) => (
  <Link href={item.href} {...props} key={item.id}>
    {item.title}
  </Link>
));
`,
    '/tmp/compiler-jsx-key-before-spread.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '<Link key={item.id} href={item.href} {...props}>');
  notIncludes(result.code, 'key: item.id');
});

test('compiler lowers direct class name chain jsx css prop through react adapter preset', () => {
  const { className: cx } = createClassNameFn({
    selectors: {},
    transform: classNameTransform({
      transform(className) {
        if (className === 'flex') return { display: 'flex' };
        if (className === 'min-h-screen') return { minHeight: '100vh' };
        return {};
      },
    }),
  });
  const compiler = createCompiler({
    cssProp: CssPropPresets.React,
    layer: false,
    importSources: [{
      source: './style-fn',
      name: 'cx',
      styleFn: cx,
    }],
  });
  const result = compiler.transform(
    `
import { cx } from './style-fn';

const styles = {
  page: cx('min-h-screen'),
  nav: cx('flex'),
};

const view = (
  <>
    <main css={styles.page} />
    <nav css={styles.nav} />
  </>
);
`,
    '/tmp/compiler-jsx-css-prop-react-class-name.tsx',
  );

  if (!result) throw new Error('expected transform result');

  const css = result.css.join('\n');

  includes(result.code, '@fluentic/style/adapter/react');
  includes(result.code, 'css: styles.page');
  includes(result.code, 'css: styles.nav');
  includes(css, 'min-height: 100vh');
  includes(css, 'display: flex');
});

test('compiler lowers intrinsic jsx css prop through custom adapter path', () => {
  const compiler = createCompiler({
    cssProp: {
      adapter: '@acme/fluentic-jsx-adapter',
    },
    layer: false,
  });

  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = { root: style({ color: 'red' }) };
const view = <div css={styles.root} />;
`,
    '/tmp/compiler-jsx-css-prop-custom-adapter.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@acme/fluentic-jsx-adapter');
  includes(result.code, 'mergeJsxProps');
  includes(result.code, 'css: styles.root');
});

test('plugin compiler rewrites react jsx css prop adapter imports through runtime mode', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {
      cssProp: CssPropPresets.React,
    },
    runtimeMode: CompilerRuntimeMode.Dev,
  });

  const result = compiler.transform(
    `
import { style } from "@fluentic/style";

const styles = { root: style({ color: "red" }) };
export const value = <div css={styles.root} />;
`,
    '/project/src/App.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/entry/dev/adapter/react');
  notIncludes(result.code, '@fluentic/style/adapter/react');
});

test('plugin compiler keeps server rsc dev css prop adapter imports on rsc runtime', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {
      cssProp: CssPropPresets.React,
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
import { style } from "@fluentic/style";

const styles = { root: style({ color: "red" }) };
export const value = <div css={styles.root} />;
`,
    filePath: '/project/src/server-page.tsx',
    sourcemap: null,
  });

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/entry/rsc-dev/adapter/react');
  includes(result.code, '@fluentic/style/entry/rsc-dev');
  notIncludes(result.code, '@fluentic/style/entry/dev/adapter/react');
});

test('plugin compiler rewrites use client rsc dev css prop adapter imports to dev runtime', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {
      cssProp: CssPropPresets.React,
    },
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.compiler.compileDebugRSC({
    code: `
'use client';

import { style } from "@fluentic/style";

const styles = { root: style({ color: "red" }) };
export const value = <button css={styles.root} />;
`,
    filePath: '/project/src/client-filter.tsx',
    sourcemap: null,
  });

  if (!result) throw new Error('expected transform result');

  includes(result.code, '@fluentic/style/entry/dev/adapter/react');
  includes(result.code, '@fluentic/style/entry/dev');
  notIncludes(result.code, '@fluentic/style/entry/rsc-dev/adapter/react');
});

test('plugin compiler rewrites rsc dev helper imports through runtime mode', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {},
    runtimeMode: CompilerRuntimeMode.RscDev,
  });

  const result = compiler.transform(
    [
      'import { StyleDev } from "@fluentic/style/dev/rsc";',
      'export { StyleDev as FluenticStyleDev } from "@fluentic/style/dev/rsc";',
      'export const value = StyleDev;',
    ].join('\n'),
    '/project/src/App.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, 'from "@fluentic/style/entry/rsc-dev/dev"');
  notIncludes(result.code, '@fluentic/style/dev/rsc');
});

test('plugin compiler rewrites rsc prod extracted runtime imports', () => {
  const compiler = createPluginCompiler({
    dev: false,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    options: {},
    runtimeMode: CompilerRuntimeMode.RscProd,
  });

  const result = compiler.transform(
    `
import { combineStyle, getClassName, style } from "@fluentic/style";

const styles = {
  card: style.slot({ color: "red" }),
};

export function render() {
  const css = combineStyle(styles);
  return getClassName(css.card);
}
`,
    '/project/src/rsc-prod.tsx',
  );

  if (!result) throw new Error('expected transform result');

  includes(result.code, 'from "@fluentic/style/entry/rsc-prod/runtime"');
  includes(result.code, 'getClassName(css.card)');
  notIncludes(result.code, 'from "@fluentic/style/entry/prod/runtime"');
});

test('webpack loader rewrites dev style imports to the dev runtime', async () => {
  const compilerId = 'test-webpack-dev-runtime';

  webpackRegistry.setEntry(compilerId, {
    transform() {
      return {
        code: [
          'import { style } from "@fluentic/style/entry/dev";',
          'import { jsx } from "@fluentic/style/plugin/jsx/jsx-runtime";',
          'export const value = jsx("div", { css: style({ color: "red" }) });',
        ].join('\n'),
        map: null,
        rules: [],
      };
    },
  });

  const result = await new Promise<{ code: string; map: unknown; }>((resolve, reject) => {
    webpackLoader.call(
      {
        async() {
          return (err: Error | null, code?: string, map?: unknown) => {
            if (err) {
              reject(err);
              return;
            }

            resolve({ code: code ?? '', map });
          };
        },
        getOptions() {
          return { compilerId };
        },
        resourcePath: '/project/src/App.tsx',
        rootContext: '/project',
      } as never,
      'export {};',
      undefined,
    );
  });

  includes(result.code, '@fluentic/style/entry/dev');
  includes(result.code, '@fluentic/style/plugin/jsx/jsx-runtime');
  notIncludes(result.code, 'from "@fluentic/style"');
  notIncludes(result.code, '@fluentic/style/entry/dev/jsx-runtime');
});

test('cache file writes preserve timestamp when content is unchanged', () => {
  const cacheDir = mkdtempSync(path.join(tmpdir(), 'fluentic-style-cache-'));
  const filePath = writeCacheFile(cacheDir, 'runtime.js', 'export {};');
  const timestamp = new Date('2024-01-01T00:00:00.000Z');

  utimesSync(filePath, timestamp, timestamp);
  writeCacheFile(cacheDir, 'runtime.js', 'export {};');

  equal(statSync(filePath).mtimeMs, timestamp.getTime());
});

test('compiler can disable extracted css layer wrapping', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' });
`,
    '/tmp/compiler-layer-disabled.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(css, '@layer');
  includes(css, 'color: red');
});

test('compiler uses custom extracted css layer config', () => {
  const compiler = createCompiler({
    css: {
      layers: ['reset', '$layer', 'overrides'],
      layerNamespace: 'app',
    },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ color: 'red' });
`,
    '/tmp/compiler-layer-custom.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '@layer reset, app, app.important, overrides;');
  includes(css, ', overrides;');
  includes(css, '@layer app {');
  equal(countOccurrences(css, '@layer app {'), 1);
});

test('compiler extracts style imports from root entry', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style.slot({ display: 'grid', gap: 16 });
`,
    '/tmp/compiler-root-entry.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'display: grid');
  includes(css, 'gap: 16px');
  includes(result.code, 'createExtractedSlot');
});

test('compiler extracts explicit getClassName calls for next link props', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { combineStyle, style } from '@fluentic/style';
import { getClassName } from '@fluentic/style';
import Link from 'next/link';

const page = {
  nav: style.slot({ display: 'flex' }),
  link: style.slot({ color: 'black', textDecoration: 'none' }).hover({ color: 'teal' }),
};

export function Chrome() {
  const css = combineStyle(page);

  return (
    <nav css={css.nav}>
      <Link href="/" {...getClassName(css.link)}>Home</Link>
    </nav>
  );
}
`,
    '/tmp/compiler-next-link-get-class-name.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'from "@fluentic/style/entry/prod/runtime"');
  includes(result.code, 'getClassName(css.link)');
  includes(result.css.join('\n'), 'text-decoration: none');
  includes(result.css.join('\n'), ':hover');
});

test('compiler keeps bindScope on prod runtime import', () => {
  const compiler = createCompiler({
    layer: false,
    css: { debugClassName: true },
  });
  const result = compiler.transform(
    `
import { bindScope, combineStyle, style } from '@fluentic/style';

const cardStyles = {
  card: style.slot({ padding: 16 }),
  label: style.slot({ color: 'black' }),
};

export function Card(props) {
  const css = combineStyle(
    cardStyles,
    bindScope(cardStyles.card, props.theme),
  );

  return <article css={css.card}><p css={css.label}>Label</p></article>;
}
`,
    '/tmp/compiler-bind-scope-runtime.tsx',
  );

  if (!result) throw new Error('expected compiler transform result');

  includes(result.code, 'from "@fluentic/style/entry/prod/runtime"');
  includes(result.code, 'bindScope(cardStyles.card, props.theme)');
  includes(result.code, 'combineStyle(cardStyles');
  includes(result.css.join('\n'), 'padding: 16px');
});

test('compiler dedupes identical extracted style declarations in production mode', () => {
  const compiler = createCompiler({
    layer: false,
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const one = style({ color: 'purple' });
const two = style({ color: 'purple' });
`,
    '/tmp/compiler-local-classname.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const classNames = result.css
    .map((rule) => rule.match(/^\.(.+?)\{/)?.[1])
    .filter((className) => typeof className === 'string');

  equal(classNames.length, 1);
  equal(classNames[0]?.length, 7);
});

test('compiler keeps extracted style declarations callsite-local in dev mode', () => {
  const compiler = createPluginCompiler({
    dev: true,
    projectDir: testDir,
    cacheDir: testDir + '.test-cache',
    runtimeMode: CompilerRuntimeMode.Dev,
    options: {
      css: { layer: false },
    },
  });
  const result = compiler.compiler.compileExtract({
    code: `
import { style } from '@fluentic/style';

const one = style({ color: 'purple' });
const two = style({ color: 'purple' });
`,
    filePath: '/tmp/compiler-dev-local-classname.ts',
    sourcemap: null,
  });

  if (!result) throw new Error('expected compiler transform result');

  const classNames = getCssClassNames(compiler.compiler.getExtractedCss().split('\n').filter(Boolean));

  equal(classNames.length, 2);
  notEqual(classNames[0], classNames[1]);
  includes(classNames[0] ?? '', 'color-purple');
});

test('compiler sorts extracted css by layer priority', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true } });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ marginTop: 2, margin: 1 }).hover({ color: 'red' }).media('(max-width: 600px)', { display: 'flex' });
`,
    '/tmp/compiler-layer-sort.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  before(css, '.margin-', '.margin-top-');
  before(css, '.margin-top-', '@media (max-width: 600px)');
  before(css, '@media (max-width: 600px)', '.color-hover-red');
});

test('layer priority keeps parent and media inside selector buckets', () => {
  const beforePriority = (low: LayerPriority, high: LayerPriority) => {
    equal(compareLayerPriority(low, high) < 0, true);
  };

  const base: LayerPriority = [0, 0, 0, 0, 0, 0, 0];
  const weightedBaseMedia: LayerPriority = [0, 0, 0, 4, 0, 0, 0];
  const parentSelector: LayerPriority = [0, 1, 8, 4, 0, 0, 0];
  const directSelector: LayerPriority = [0, 2, 0, 0, 0, 0, 0];
  const directSelectorMedia: LayerPriority = [0, 2, 0, 4, 0, 0, 0];
  const parentDirectSelector: LayerPriority = [0, 2, 1, 0, 0, 0, 0];
  const priorityDirectSelector: LayerPriority = [0, 4, 0, 0, 0, 0, 0];
  const explicitValue: LayerPriority = [1, 0, 0, 0, 0, 0, 0];

  beforePriority(base, weightedBaseMedia);
  beforePriority(weightedBaseMedia, parentSelector);
  beforePriority(parentSelector, directSelector);
  beforePriority(directSelector, directSelectorMedia);
  beforePriority(directSelectorMedia, parentDirectSelector);
  beforePriority(parentDirectSelector, priorityDirectSelector);
  beforePriority(priorityDirectSelector, explicitValue);
});

test('compiler expands value, media, selector, and property priority layers', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true } });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ color: 'black' })
  .select('.is-open', { color: 'green' })
  .hover({ color: 'red' })
  .media('(max-width: 700px)', { color: 'blue' })
  .media(2, '(max-width: 600px)', { color: 'purple' })
  .media(2, '(max-width: 600px)', { color: style.weight('orange', 1) });

const equalWeight = style({ backgroundColor: style.weight('black', 1) })
  .media(2, '(max-width: 600px)', { backgroundColor: style.weight('purple', 1) })
  .hover({ backgroundColor: style.weight('red', 1) });
`,
    '/tmp/compiler-expanded-layer-priority.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  before(css, 'color: black', '@media (max-width: 700px)');
  before(css, '@media (max-width: 700px)', '@media (max-width: 600px)');
  before(css, 'color: purple', 'color: green');
  before(css, 'color: green', 'color: red');
  before(css, 'color: red', 'color: orange');
  before(css, 'color: purple', 'color: orange');
  before(css, 'background-color: black', 'background-color: purple');
  before(css, 'background-color: purple', 'background-color: red');
});

test('compiler sorts direct scope overrides after slot shorthand priority', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true } });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const styles = {
  button: style.slot({ background: 'black' }).hover({ backgroundColor: 'green' }),
};

const scope = style.scope([
  styles.button().hover({ background: '#ad5a2b' }),
]);
`,
    '/tmp/compiler-scope-origin-priority.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  before(css, 'background-color: green', 'background: #ad5a2b');
});

test('compiler extracts createTheme token overrides to an extracted theme', () => {
  const compiler = createCompiler({ layer: false, css: { themeNamePrefix: 'theme-' } });
  const result = compiler.transform(
    `
import { createTheme, createToken } from '@fluentic/style';

const color = createToken('blue');
export const dark = createTheme([color('red')], 'dark');
`,
    '/tmp/compiler-theme.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedTheme');
  includes(css, '.theme-');
  includes(css, ':red');
  notIncludes(result.code, 'createTheme,');
});

test('compiler extracts createTheme from root import source', () => {
  const compiler = createCompiler({ layer: false, css: { themeNamePrefix: 'theme-' } });
  const result = compiler.transform(
    `
import { createTheme, createToken } from '@fluentic/style';

const color = createToken('blue');
export const dark = createTheme([color('red')], 'dark');
`,
    '/tmp/compiler-theme-root.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedTheme');
  includes(css, '.theme-');
  includes(css, ':red');
  notIncludes(result.code, 'createTheme,');
});

test('compiler extracts createTheme with imported nested tokens and aliases', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
import { createTheme, style } from '@fluentic/style';
import { brand, tokens } from './fixtures/theme_tokens';

export const theme = createTheme([
  tokens.color.text('white'),
  tokens.color.bg(brand),
]);

export const styles = {
  root: style.slot({
    color: tokens.color.text,
    backgroundColor: tokens.color.bg,
  }),
};
`,
    fileURLToPath(new URL('./theme-entry.ts', import.meta.url)),
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedTheme');
  includes(css, ':white');
  includes(css, 'var(--token-');
  includes(css, 'blue');

  const textVar = css.match(/color: var\(--token-([^,)]+)/)?.[1];
  const bgVar = css.match(/background-color: var\(--token-([^,)]+)/)?.[1];

  if (!textVar || !bgVar) {
    throw new Error(`expected imported token styles in ${css}`);
  }

  notEqual(textVar, bgVar);
  includes(css, '--token-' + textVar + ':white');
  includes(css, '--token-' + bgVar + ':var(--token-');
  notIncludes(css, '[object Object]');
});

test('compiler extracts createTheme from named token proxy members', () => {
  const compiler = createCompiler({ layer: false, css: { themeNamePrefix: 'theme-' } });
  const result = compiler.transform(
    `
import { createTheme } from '@fluentic/style';
import { createNamedTokens } from '@fluentic/style/dialect';

export const Colors = createNamedTokens('app.color', {
  accent: '#2563eb',
  accentHover: '#1d4ed8',
});

export const Themes = {
  brand: createTheme([
    Colors.accent('#60a5fa'),
    Colors.accentHover('#2563eb'),
  ]),
};
`,
    '/tmp/compiler-named-token-theme.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedTheme');
  includes(css, '.theme-');
  includes(css, '--token-app-color-accent');
  includes(css, '--token-app-color-accentHover');
  includes(css, ':#60a5fa');
  includes(css, ':#2563eb');
  notIncludes(result.code, 'createTheme,');
});

test('compiler extracts createTheme from named token proxy members with spread color scales', () => {
  const compiler = createCompiler({ layer: false, css: { themeNamePrefix: 'theme-' } });
  const result = compiler.transform(
    `
import { createTheme } from '@fluentic/style';
import { createNamedTokens } from '@fluentic/style/dialect';
import { defaultTailwindColors } from '@fluentic/style/presets/tailwind';

export const Colors = createNamedTokens('app.color', {
  ...defaultTailwindColors,
  accent: '#2563eb',
});

export const Themes = {
  brand: createTheme([
    Colors.accent('#60a5fa'),
    Colors.blue['600']('#2563eb'),
  ]),
};
`,
    testDir + '/compiler-named-token-theme-spread-scale.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\\n');

  includes(result.code, 'createExtractedTheme');
  includes(css, '.theme-');
  includes(css, '--token-app-color-accent');
  includes(css, '--token-app-color-blue-600');
  includes(css, ':#60a5fa');
  includes(css, ':#2563eb');
  notIncludes(result.code, 'createTheme,');
});

test('compiler keeps token identity across separately extracted theme and style modules', () => {
  const compiler = createCompiler({ layer: false });
  const themeFile = fileURLToPath(new URL('./fixtures/theme_cross_themes.ts', import.meta.url));
  const stylesFile = fileURLToPath(new URL('./fixtures/theme_cross_styles.ts', import.meta.url));

  const themeResult = compiler.transform(readFileSync(themeFile, 'utf8'), themeFile);
  const stylesResult = compiler.transform(readFileSync(stylesFile, 'utf8'), stylesFile);

  if (!themeResult) throw new Error('expected theme compiler transform result');
  if (!stylesResult) throw new Error('expected styles compiler transform result');

  const css = stylesResult.css.join('\n');
  const themeTextVar = css.match(/(--token-color--text[^:;{]*):#0f172a/)?.[1];
  const themeSurfaceVar = css.match(/(--token-color--surface[^:;{]*):var\(--token-/)?.[1];
  const themeSpaceVar = css.match(/(--token-space--panel[^:;{]*):32/)?.[1];
  const styleTextVar = css.match(/color: var\((--token-[^,)]+)/)?.[1];
  const styleSurfaceVar = css.match(/background-color: var\((--token-[^,)]+)/)?.[1];
  const styleSpaceVar = css.match(/padding: var\((--token-[^,)]+)/)?.[1];

  if (!themeTextVar || !themeSurfaceVar || !themeSpaceVar) {
    throw new Error(`expected extracted theme token variables in ${css}`);
  }

  equal(styleTextVar, themeTextVar);
  equal(styleSurfaceVar, themeSurfaceVar);
  equal(styleSpaceVar, themeSpaceVar);
  notEqual(themeTextVar, themeSurfaceVar);
  notEqual(themeSurfaceVar, themeSpaceVar);
  includes(themeResult.code, 'createExtractedTheme');
  includes(stylesResult.code, 'createExtractedSlot');
});

test('compiler rejects createTheme values that are not token overrides', () => {
  const compiler = createCompiler({ layer: false });
  let error: unknown = null;

  try {
    compiler.transform(
      `
import { createTheme } from '@fluentic/style';

export const theme = createTheme(['red']);
`,
      '/tmp/compiler-theme-invalid.ts',
    );
  } catch (err: unknown) {
    error = err;
  }

  assertCompileError(error, 'must be a token override');
});

test('compiler default hashed class names do not need leading digit escapes', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ width: 18, display: 'flex', color: 'red' });
`,
    '/tmp/compiler-hash-leading-digit.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  notIncludes(css, '\\31');
  includes(css, '{width: 18px}');
  includes(css, '{display: flex}');
  includes(css, '{color: red}');
});

test('compiler hash length is configurable', () => {
  const compiler = createCompiler({ layer: false, css: { hashLength: 3 } });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({ width: 18, display: 'flex', color: 'red' });
`,
    '/tmp/compiler-class-name-hash-length.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const classNames = getCssClassNames(result.css);

  equal(classNames.length, 3);
  for (const className of classNames) {
    equal(className.slice(className.lastIndexOf('-') + 1).length, 3);
  }
});

test('compiler debug extracted css keeps readable values and hash suffix', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true } });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({
  width: 18,
  opacity: 0.5,
  color: 'red',
  backgroundImage: 'linear-gradient(red, blue)',
}).hover({
  color: 'blue',
  opacity: 0.25,
});
`,
    '/tmp/compiler-debug-css.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, 'width');
  includes(css, '{width: 18px}');
  includes(css, 'opacity');
  includes(css, '{opacity: 0.5}');
  includes(css, 'color-red');
  includes(css, '{color: red}');
  includes(css, 'background-image');
  includes(css, '{background-image: linear-gradient(red, blue)}');
  includes(css, 'color-hover-blue');
  includes(css, ':hover{color: blue}');
  includes(css, 'opacity-hover');
  includes(css, ':hover{opacity: 0.25}');
});

test('compiler debug classNameFormat applies property and value lengths independently', () => {
  const compiler = createCompiler({
    layer: false,
    css: {
      debugClassName: true,
      classNameFormat: '[(property:16!)][-(value:6)]-$hash',
    },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({
  backgroundImage: 'none',
  color: 'rebeccapurple',
  width: 18,
});
`,
    '/tmp/compiler-debug-lengths.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '.background-image-');
  includes(css, '.color-');
  includes(css, '.width-');
});

test('compiler debug classNameFormat keeps common keyword values with value length', () => {
  const compiler = createCompiler({
    layer: false,
    css: {
      debugClassName: true,
      classNameFormat: '[(property)][-(value:10)]-$hash',
    },
  });
  const result = compiler.transform(
    `
import { style } from '@fluentic/style';

const rule = style({
  alignItems: 'center',
  boxSizing: 'border-box',
  cursor: 'pointer',
  display: 'flex',
  fontSize: '1.5rem',
  fontWeight: 820,
  justifyContent: 'center',
  overflow: 'hidden',
  pointerEvents: 'none',
  textTransform: 'uppercase',
});
`,
    '/tmp/compiler-debug-keyword-values.ts',
  );

  if (!result) throw new Error('expected compiler transform result');

  const css = result.css.join('\n');

  includes(css, '.items-center-');
  includes(css, '.box-sizing-border-box-');
  includes(css, '.cursor-pointer-');
  includes(css, '.display-flex-');
  includes(css, '.font-820-');
  includes(css, '.font-size-');
  includes(css, '.justify-center-');
  includes(css, '.overflow-hidden-');
  includes(css, '.pointer-none-');
  includes(css, '.text-transform-uppercase-');
});

// Keep fixtures inside the package for dependency resolution, but do not leave
// temporary tsconfigs behind for subsequent workspace checks.
const workspaceFixtures: string[] = [];
function createWorkspaceFixture(prefix: string): string {
  const root = mkdtempSync(path.join(testDir, prefix));
  workspaceFixtures.push(root);
  return root;
}
process.on('exit', () => {
  for (const root of workspaceFixtures) {
    rmSync(root, { recursive: true, force: true });
    rmSync(root + '.test-cache', { recursive: true, force: true });
  }
});

test('compiler extracts absolute and relative sheet layers with explicit root ordering', () => {
  const compiler = createCompiler({
    css: {
      layer: true,
      layerNamespace: 'fluentic',
      layers: ['reset', '$layer', 'overrides'],
    },
  });
  const result = compiler.transform(
    `
    import { style } from '@fluentic/style';
    import { createSheet } from '@fluentic/style/css';
    export const regular = style({ display: 'block' });
    export const reset = createSheet({ layer: 'reset' }, [style.selector('&', { margin: 0 })]);
    export const relative = createSheet({ layer: '.reset' }, [style.selector('*', { boxSizing: 'border-box' })]);
    export const overrides = createSheet({ layer: 'overrides', specificity: 2 }, [style.selector('&', { margin: 0 })]);
    export const reserved = createSheet({ layer: 'sheet' }, [style.selector('input', { color: 'red' })]);
  `,
    '/tmp/compiler-named-sheet-layers.ts',
  );
  if (!result) throw new Error('expected compiler output');
  const css = result.css.join('\n');
  includes(result.code, 'createExtractedSheet');
  notIncludes(result.code, 'createSheet(');
  includes(result.code, '".reset"');
  includes(
    css,
    '@layer reset, reset.important, fluentic, fluentic.important, fluentic.reset, fluentic.reset.important, sheet, sheet.important, overrides, overrides.important;',
  );
  for (const name of ['reset', 'fluentic.reset', 'overrides', 'sheet']) includes(css, '@layer ' + name + ' {');
  notIncludes(css, ':where(.');
  notIncludes(css, '@layer fluentic.sheet');
});

test('compiler keeps named sheet layers when ordinary style layers are disabled', () => {
  const compiler = createCompiler({ css: { layer: false, layers: ['$layer', 'reset'] } });
  const result = compiler.transform(
    `
    import { style } from '@fluentic/style';
    import { createSheet } from '@fluentic/style/css';
    export const reset = createSheet({ layer: 'reset' }, [style.selector('&', { margin: 0 })]);
    export const relative = createSheet({ layer: '.reset' }, [style.selector('&', { padding: 0 })]);
  `,
    '/tmp/compiler-disabled-named-sheet-layers.ts',
  );
  if (!result) throw new Error('expected compiler output');
  const css = result.css.join('\n');
  includes(css, '@layer reset, reset.important;');
  includes(css, '@layer reset {');
  notIncludes(css, '@layer css.reset {');
});

for (const layer of [true, false, 'reset', '.reset'] as const) {
  test(`compiler extracts inline curried selectors like direct selector styles in layer ${layer}`, () => {
    const compiler = createCompiler({ css: { layerNamespace: 'fluentic' } });
    const compile = (selector: string) => {
      const result = compiler.transform(
        `
        import { style } from '@fluentic/style';
        import { createSheet } from '@fluentic/style/css';
        export const appDefaults = createSheet({ layer: ${JSON.stringify(layer)} }, [${selector}]);
      `,
        '/tmp/compiler-inline-curried-selector.ts',
      );
      if (!result) throw new Error('expected compiler output');
      includes(result.code, 'createExtractedSheet');
      notIncludes(result.code, 'createSheet(');
      includes(result.css.join('\n'), ' h1{font-size: 1.5rem}');
      return result.css;
    };
    const direct = compile("style.selector('h1', { fontSize: '1.5rem' })");
    const curried = compile("style.selector('h1')({ fontSize: '1.5rem' })");
    deepEqual(curried, direct);
  });
}

test('compiler extracts curried selector arrays with fragments and chained conditions', () => {
  const compiler = createCompiler({ css: { layerNamespace: 'fluentic' } });
  const result = compiler.transform(
    `
    import { style as ui } from '@fluentic/style';
    import { createSheet } from '@fluentic/style/css';
    const typography = ui({ fontSize: '1.5rem' });
    export const appDefaults = createSheet({ layer: '.reset', specificity: 2 }, [
      ui.selector(['h1', 'h2'])(typography).hover({ color: 'red' }).media('(max-width: 700px)', { display: 'none' }),
      ui.selector('&')({ margin: 0 }),
    ]);
  `,
    '/tmp/compiler-curried-selector-chains.ts',
  );
  if (!result) throw new Error('expected compiler output');
  includes(result.code, 'createExtractedSheet');
  notIncludes(result.code, 'createSheet(');
  const css = result.css.join('\n');
  includes(css, '@layer fluentic.reset');
  for (const selector of ['h1', 'h2']) {
    includes(css, ` ${selector}{font-size: 1.5rem}`);
    includes(css, ` ${selector}:hover{color: red}`);
    includes(css, ` ${selector}{display: none}`);
  }
  includes(css, '@media (max-width: 700px)');
  includes(css, '{margin: 0px}');
});

test('compiler extracts and erases global sheets and unused selector inputs', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
    import { style } from '@fluentic/style';
    import { createGlobalSheet as globalSheet } from '@fluentic/style/css';
    const margin = 0;
    const body = style.selector('body', { margin });
    globalSheet([body, style.selector(['h1', 'h2']).hover({ color: 'red' }),
      style.selector('main').media('(max-width: 700px)', { display: 'none' })]);
    globalSheet({ layer: 'reset' }, [style.selector('html', { padding: 0 })]);
  `,
    '/tmp/global-sheet.ts',
  );
  if (!result) throw new Error('expected extraction');
  const css = result.css.join('\n');
  includes(css, 'body{margin: 0px}');
  includes(css, 'h1:hover{color: red}');
  includes(css, 'h2:hover{color: red}');
  includes(css, 'main{display: none}');
  includes(css, '@layer reset');
  notIncludes(css, ':where(');
  notIncludes(result.code, 'globalSheet');
  notIncludes(result.code, 'style.selector');
  notIncludes(result.code, 'const body');
  notIncludes(result.code, 'const margin');
});

test('compiler extracts function globals and preserves shared selector inputs', () => {
  const compiler = createCompiler({ layer: false });
  const result = compiler.transform(
    `
    import { style } from '@fluentic/style';
    import { createGlobalSheet } from '@fluentic/style/css';
    export const shared = style.selector('body', { color: 'red' });
    createGlobalSheet([shared]);
    export function install() { createGlobalSheet([style.selector('aside', { color: 'blue' })]); }
  `,
    '/tmp/global-sheet-conditional.ts',
  );
  if (!result) throw new Error('expected extraction');
  notIncludes(result.code, 'createGlobalSheet');
  includes(result.code, 'shared');
  includes(result.css.join('\n'), 'aside{color: blue}');
});

for (const layer of [false, true, 'reset', '.reset'] as const) {
  test(`compiler extracts global layer ${layer} without a runtime helper`, () => {
    const compiler = createCompiler({ css: { layerNamespace: 'fluentic' } });
    const result = compiler.transform(
      `
      import { style } from '@fluentic/style';
      import { createGlobalSheet } from '@fluentic/style/css';
      createGlobalSheet({ layer: ${JSON.stringify(layer)} }, [style.selector('body', { color: 'red' })]);
    `,
      '/tmp/global-sheet-layer.ts',
    );
    if (!result) throw new Error('expected extraction');
    equal(result.code.trim(), '');
    const css = result.css.join('\n');
    includes(css, 'body{color: red}');
    if (layer) {
      includes(css, '@layer ' + (layer === true ? 'fluentic' : layer === '.reset' ? 'fluentic.reset' : layer));
    } else notIncludes(css, '@layer');
  });
}

for (
  const [input, message] of [
    ["{ weight: 2 }, [style.selector('body', { color: 'red' })]", 'only supports layer and order'],
    ["[style.selector('&', { color: 'red' })]", 'explicit selectors'],
  ]
) {
  test(`compiler rejects invalid global sheet: ${message}`, () => {
    let error: unknown;
    try {
      createCompiler().transform(
        `
        import { style } from '@fluentic/style';
        import { createGlobalSheet } from '@fluentic/style/css';
        createGlobalSheet(${input});
      `,
        '/tmp/global-sheet-invalid.ts',
      );
    } catch (caught) {
      error = caught;
    }
    assertCompileError(error, message);
  });
}

test('compiler extracts global sheets inside callbacks without requiring invocation', () => {
  const result = createCompiler({ layer: false }).transform(
    `
    import { style } from '@fluentic/style';
    import { createGlobalSheet } from '@fluentic/style/css';
    export const onClick = () => {
      createGlobalSheet([style.selector('[data-heading]', { textDecorationLine: 'underline' })]);
    };
  `,
    '/tmp/global-sheet-callback.ts',
  );
  if (!result) throw new Error('expected extraction');
  includes(result.css.join('\n'), '[data-heading]{text-decoration-line: underline}');
  notIncludes(result.code, 'createGlobalSheet');
  notIncludes(result.code, 'style.selector');
});

test('compiler retains global calls with dynamic inputs and unrelated side effects', () => {
  const result = createCompiler({ layer: false }).transform(
    `
    import { style } from '@fluentic/style';
    import { createGlobalSheet } from '@fluentic/style/css';
    const unrelated = logInitialization();
    createGlobalSheet([style.selector('body', { margin: 0 })]);
    export function install(color) {
      createGlobalSheet([style.selector('aside', { color })]);
    }
  `,
    '/tmp/global-sheet-dynamic.ts',
  );
  if (!result) throw new Error('expected extraction');
  includes(result.code, 'logInitialization()');
  includes(result.code, 'createGlobalSheet');
  includes(result.code, 'aside');
  includes(result.css.join('\n'), 'body{margin: 0px}');
  notIncludes(result.css.join('\n'), 'aside');
});

test('debug global sheets annotate module ownership without promoting render-time calls', () => {
  const result = injectStyleDebugData(
    `
    import { style } from '@fluentic/style';
    import { createGlobalSheet as globals } from '@fluentic/style/css';
    globals([style.selector('body', { margin: 0 })]);
    export function install(tone) { globals([style.selector('aside', { color: tone })]); }
  `,
    '/tmp/rsc-global-debug.ts',
  );
  if (!result) throw new Error('expected debug transform');
  equal(countOccurrences(result.code, 'globalModule:'), 1);
  includes(result.code, 'globalModule: "/tmp/rsc-global-debug.ts"');
});
