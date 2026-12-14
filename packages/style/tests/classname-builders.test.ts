import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { PrioritySelectors, selector } from '../selector';
import { classNameTransform, createClassNameFn, style } from '../style';
import {
  BUILDER_SLOT_ID,
  combineStyle,
  configureTestRuntime,
  createCompiler,
  createSheet,
  equal,
  getCallStringArgs,
  getSheetRules,
  includes,
  injectStyleDebugData,
  notIncludes,
  test,
  testDir,
} from './setup';

const utilities = {
  row: { display: 'flex' },
  red: { color: 'red' },
  blue: { backgroundColor: 'blue' },
  gap: { gap: '7px' },
  faded: { opacity: 0.4 },
  hidden: { visibility: 'hidden' },
  bold: { fontWeight: 700 },
} as const;
const { className: cx } = createClassNameFn({
  selectors: {
    ...PrioritySelectors,
    state: selector('[data-state="$"]', 'value'),
    wide: selector('@media (min-width: 800px)', 'media'),
  },
  transform: classNameTransform<keyof typeof utilities>({ transform: (name) => utilities[name] }),
});
const importSources = [{ source: './utilities', name: 'cx', styleFn: cx }];

test('class-name slots and merge retain callable identity across factories', () => {
  configureTestRuntime({ dev: true });
  const base = style({ padding: '11px' });
  const row = cx('row');
  const extras = [base, row] as const;
  const slot = cx.slot('red').wide(5, 'blue').merge(extras, cx('gap'));
  const copy = style.merge(slot, cx('bold'));
  equal(copy[BUILDER_SLOT_ID], slot[BUILDER_SLOT_ID]);
  const override = copy('hidden').merge(style({ margin: '9px' })).state('open', 'faded');
  equal(override[BUILDER_SLOT_ID], slot[BUILDER_SLOT_ID]);
  const scope = cx.scope([override]).hover([slot('blue')]);
  const scoped = combineStyle({ copy }, scope(slot));
  const css = getSheetRules(scoped.copy).map((rule) => rule.css).join('\n');
  for (
    const text of [
      'color: red',
      'display: flex',
      'padding: 11px',
      'gap: 7px',
      'font-weight: 700',
      'visibility: hidden',
      'margin: 9px',
      'opacity: 0.4',
      ':hover',
      'data-state',
      '@media',
    ]
  ) includes(css, text);
  const targets = [
    cx.merge(style({}), extras, cx('red')).hover({ opacity: 0.4 }),
    style.merge(cx(), extras, cx('red')).hover('faded'),
    style().merge(row, [base], cx('red')).hover({ opacity: 0.4 }),
  ];
  for (const target of targets) {
    const rules = getSheetRules(target).map((rule) => rule.css).join('\n');
    for (const text of ['color: red', 'display: flex', 'padding: 11px', ':hover']) includes(rules, text);
  }
  configureTestRuntime({ dev: false });
});

test('class-name selector targets support direct, curried and merged rules', () => {
  configureTestRuntime({ dev: true });
  const link = cx.selector('.link');
  const rule = link('red', 'bold').merge(style({ padding: '5px' })).hover('blue');
  const sheet = createSheet([rule, cx.selector('.panel', 'row', 'gap'), rule('hidden')]);
  const css = getSheetRules(sheet).map((rule) => rule.css).join('\n');
  for (
    const text of [
      '.link',
      '.panel',
      'font-weight: 700',
      'padding: 5px',
      'display: flex',
      'gap: 7px',
      'visibility: hidden',
      ':hover',
    ]
  ) includes(css, text);
  configureTestRuntime({ dev: false });
});

test('compiler extracts class-name slots, scopes, overrides and mixed merge inputs', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true }, importSources });
  const result = compiler.transform(
    `
import {cx} from './utilities';
import {style} from '@fluentic/style';
export const slot=cx.slot('row','red').merge([style({padding:'11px'})],cx('gap')).wide(2,'blue');
export const scope=cx.scope([slot('hidden','bold').state('open','faded').merge(style({borderWidth:'3px'}),cx('red'))]);
export const cross=style.scope().hover([slot('blue')]).merge([slot('red')]);
export const alt=style.slot({width:'13px'});
export const other=cx.scope([cx.merge(alt({height:'17px'}),style({bottom:'23px'}))]);
export const mixed=cx.merge(style({margin:'9px'}),[cx('row')],style({top:'3px'})).hover({right:'7px'});
export const reverse=style.merge(cx('bold'),style({left:'4px'})).hover('red');
`,
    '/tmp/class-builders.ts',
  );
  if (!result) throw new Error('missing extraction');
  const css = result.css.join('\n');
  for (const text of ['createExtractedSlot', 'createExtractedScope', 'createExtractedStyle']) {
    includes(result.code, text);
  }
  for (const text of ['.merge(', '.scope(', '.slot(', '.state(', 'cx(']) notIncludes(result.code, text);
  for (
    const text of [
      'display: flex',
      'color: red',
      'padding: 11px',
      'gap: 7px',
      'background-color: blue',
      '@media',
      'visibility: hidden',
      'font-weight: 700',
      'data-state',
      'opacity: 0.4',
      'border-width: 3px',
      'height: 17px',
      'bottom: 23px',
      'margin: 9px',
      'top: 3px',
      'right: 7px',
      'left: 4px',
    ]
  ) includes(css, text);
});

test('compiler extracts direct and curried class-name sheet rules', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true }, importSources });
  const result = compiler.transform(
    `
import {cx} from './utilities';
import {style} from '@fluentic/style';
import {createSheet} from '@fluentic/style/css';
export const sheet=createSheet([
 cx.selector('.panel','row',cx.weight('gap',2)),
 cx.selector('.link')('red','bold').hover('blue').merge(style({padding:'5px'})),
 cx.selector('.item').state('open','hidden').wide('faded'),
]);
`,
    '/tmp/class-sheet.ts',
  );
  if (!result) throw new Error('missing sheet');
  notIncludes(result.code, '.selector(');
  const css = result.css.join('\n');
  for (
    const text of [
      '.panel{display: flex}',
      '.panel{gap: 7px}',
      '.link{color: red}',
      '.link{font-weight: 700}',
      '.link:hover{background-color: blue}',
      '.link{padding: 5px}',
      '.item[data-state="open"]',
      '@media',
    ]
  ) includes(css, text);
});

test('class-name overrides retain debug token locations', () => {
  const result = injectStyleDebugData(
    `
import {cx} from './utilities';
const slot=cx.slot('row');
const scope=cx.scope([slot('bold').hover('blue')]);
`,
    '/tmp/class-override.ts',
    { importSources },
  );
  includes(result.code, '"bold"');
  includes(result.code, '"blue"');
});

test('compiler resolves a named merge target without losing its factory or slot ID', () => {
  const compiler = createCompiler({ layer: false, css: { debugClassName: true }, importSources });
  const result = compiler.transform(
    `
import {cx} from './utilities';
import {style} from '@fluentic/style';
const initial=cx('row');
const label=cx.slot('bold');
export const title=style.merge(initial,style({padding:'4px'})).hover('red');
export const copy=cx.merge(label,style({margin:'13px'}));
const override=copy('blue').hover('faded');
const overrides=[override];
export const scope=cx.scope(overrides);
`,
    '/tmp/class-named.ts',
  );
  if (!result) throw new Error('missing named merge');
  notIncludes(result.code, '.merge(');
  notIncludes(result.code, '.scope(');
  notIncludes(result.code, 'copy(');
  notIncludes(result.code, 'const overrides');
  const ids = Array.from(result.code.matchAll(/createExtractedSlot\("([^"]+)"/g), (m) => m[1]);
  equal(ids.length, 2);
  equal(ids[0], ids[1]);
  const css = result.css.join('\n');
  for (const text of ['color: red', 'margin: 13px', 'background-color: blue']) includes(css, text);
});

test('imported merged slots retain the original class-name transform and identity', () => {
  const dir = mkdtempSync(testDir + 'tmp-utility-slot-');
  try {
    const source = `
      import {cx} from './utilities';
      import {style} from '@fluentic/style';
      const initial = cx.slot('row');
      export const label = style.merge(initial, style({padding:'9px'}));
    `;
    const path = dir + '/parts.ts';
    writeFileSync(path, source);
    const compiler = createCompiler({ layer: false, importSources });
    const parts = compiler.transform(source, path);
    const result = compiler.transform(
      `
      import { style } from '@fluentic/style';
      import { label } from './parts';
      export const group = style.scope([label('blue').state('open','red')]);
    `,
      dir + '/component.ts',
    );
    if (!parts || !result) throw new Error('Expected imported slot extraction');
    const [id] = getCallStringArgs(parts.code, 'createExtractedSlot');
    includes(result.code, '[4, "' + id + '",');
    const css = result.css.join('\n');
    includes(css, 'background-color: blue');
    includes(css, 'data-state="open"');
    includes(css, 'color: red');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('registered class-name slots extract merged local arrays, scopes and sheet rules', () => {
  for (const suffix of ['', ' as const']) {
    const result = createCompiler({ layer: false, importSources }).transform(
      `
      import { cx } from './utilities';
      import { style } from '@fluentic/style';
      import { createSheet } from '@fluentic/style/css';
      const button = cx.slot('row');
      const spacing = style({ padding: '8px' });
      const extras = [spacing, cx('gap')]${suffix};
      export const padded = style.merge(button, extras);
      export const theme = cx.scope([padded('blue')]);
      export const sheet = createSheet([cx.selector('.external-label', 'bold')]);
      `,
      '/tmp/merged-utilities.ts',
    );
    if (!result) throw new Error('Expected extracted merge');
    notIncludes(result.code, '.merge(');
    notIncludes(result.code, '.scope(');
    const ids = getCallStringArgs(result.code, 'createExtractedSlot');
    equal(ids.length, 2);
    equal(ids[0], ids[1]);
    const css = result.css.join('\n');
    for (
      const rule of [
        'display: flex',
        'padding: 8px',
        'gap: 7px',
        'background-color: blue',
        '.external-label',
        'font-weight: 700',
      ]
    ) {
      includes(css, rule);
    }
  }
});

test('named merge arrays resolve utilities in their declaration scope', () => {
  const result = createCompiler({ layer: false, importSources }).transform(
    `
    import { cx } from './utilities';
    import { style } from '@fluentic/style';
    const extras = [cx('row')];
    export function card(cx) {
      return style().merge(extras).hover({ color: 'red' });
    }
    `,
    '/tmp/shadowed-utilities.ts',
  );
  if (!result) throw new Error('Expected extracted chain');
  notIncludes(result.code, '.merge(');
  includes(result.css.join('\n'), 'display: flex');
});

test('merge does not inline the initializer of a mutated utility array', () => {
  const result = createCompiler({ layer: false, importSources }).transform(
    `
    import { cx } from './utilities';
    import { style } from '@fluentic/style';
    const extras = [cx('row')];
    extras.push(cx('blue'));
    export const card = style.merge(style({ padding: 8 }), extras);
    `,
    '/tmp/mutated-utilities.ts',
  );
  if (!result) throw new Error('Expected extracted utilities');
  includes(result.code, '.merge(');
});
