import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { checkRuntimeBudget, formatBytes, renderReport, replaceReport, syncReportFiles } from './bundle-report.mjs';

const packageRoot = resolve(import.meta.dirname, '..');
const distRoot = join(packageRoot, 'dist');
const workspaceRoot = resolve(packageRoot, '../..');
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
if (
  args.some((arg) => !['--write', '--check'].includes(arg)) || (args.includes('--write') && args.includes('--check'))
) {
  throw new Error('Usage: report-bundle.mjs [--write | --check]');
}
const reportRoot = join(tmpdir(), 'fluentic-style-bundle-report');

const entries = [
  {
    name: 'dev runtime',
    imports: [
      ['jsx/jsx-dev-runtime.js', ['Fragment', 'createElement', 'jsxDEV']],
      [
        'index.js',
        [
          'bindScope',
          'combineScope',
          'combineStyle',
          'createClassNameFn',
          'createStyleFn',
          'createTheme',
          'createToken',
          'createTokens',
          'createValues',
          'getClassName',
          'getToken',
          'style',
        ],
      ],
    ],
  },
  {
    name: 'extracted production runtime',
    imports: [
      [
        'entry/prod/runtime.js',
        [
          'getClassName',
          'combineStyle',
          'mergeClassName',
          'mergeStyle',
        ],
      ],
    ],
  },
  {
    name: 'extracted jsx runtime',
    imports: [
      ['entry/prod/jsx-runtime.js', ['Fragment', 'createElement', 'jsx', 'jsxs']],
    ],
  },
  {
    name: 'extracted generated helpers',
    imports: [
      [
        'entry/prod/extract.js',
        [
          'createExtractedScope',
          'createExtractedSlot',
          'createExtractedSlotOverride',
          'createExtractedStyle',
          'createExtractedTheme',
          'createExtractedToken',
          'createExtractedValues',
          'withTokens',
        ],
      ],
    ],
  },
  {
    name: 'optional named tokens',
    imports: [
      ['dialect/index.js', ['createNamedToken', 'createNamedTokens', 'getNamedToken']],
    ],
  },
  {
    name: 'production runtime',
    imports: [
      ['jsx/jsx-runtime.js', ['Fragment', 'createElement', 'jsx', 'jsxs']],
      [
        'index.js',
        [
          'bindScope',
          'combineScope',
          'combineStyle',
          'createClassNameFn',
          'createStyleFn',
          'createTheme',
          'createToken',
          'createTokens',
          'createValues',
          'getClassName',
          'getToken',
          'style',
        ],
      ],
    ],
  },
  {
    name: 'server dev rsc runtime',
    imports: [
      ['entry/rsc-dev/jsx-runtime.js', ['Fragment', 'createElement', 'jsx', 'jsxs']],
      [
        'entry/rsc-dev.js',
        [
          'bindScope',
          'combineScope',
          'combineStyle',
          'createClassNameFn',
          'createStyleFn',
          'createTheme',
          'createToken',
          'createTokens',
          'createValues',
          'getClassName',
          'getToken',
          'style',
        ],
      ],
    ],
  },
  {
    name: 'server production runtime',
    imports: [
      [
        'entry/rsc-prod.js',
        [
          'bindScope',
          'combineScope',
          'combineStyle',
          'createClassNameFn',
          'createStyleFn',
          'createTheme',
          'createToken',
          'createTokens',
          'createValues',
          'getClassName',
          'getToken',
          'style',
        ],
      ],
    ],
  },
  {
    name: 'server extracted production runtime',
    imports: [
      [
        'entry/rsc-prod/runtime.js',
        [
          'getClassName',
          'combineStyle',
          'bindScope',
        ],
      ],
    ],
  },
];

entries.push(
  { name: 'optional extracted sheet helper', imports: [['entry/prod/extract.js', ['createExtractedSheet']]] },
  { name: 'optional client sheet helpers', imports: [['entry/prod/css.js', ['createSheet', 'createGlobalSheet']]] },
  { name: 'nextjs dev client support', imports: [['dev/rsc.js', ['StyleDev']]] },
);

const externalDeps = new Set([
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'next/navigation',
  'next/navigation.js',
]);

const importPattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

rmSync(reportRoot, { recursive: true, force: true });
mkdirSync(reportRoot, { recursive: true });

const rows = [];

for (const entry of entries) {
  const imports = entry.imports.map(([root, names]) => [join(distRoot, root), names]);
  const missing = imports.map(([root]) => root).filter((root) => !existsSync(root));

  if (missing.length) throw new Error(`Build the package first; missing ${missing.join(', ')}`);

  const graph = collectGraph(imports.map(([root]) => root));
  const graphFiles = [...graph.files];
  const graphRaw = graphFiles.reduce((total, file) => total + statSync(file).size, 0);
  const graphGzip = gzipSize(Buffer.concat(graphFiles.map((file) => readFileSync(file))));
  const bundle = await minifyBundle(entry.name, imports);

  rows.push({
    name: entry.name,
    graphRaw,
    graphGzip,
    minRaw: bundle.raw,
    minGzip: bundle.gzip,
    files: graphFiles.length,
    deps: [...graph.externals].sort().join(', ') || '-',
  });
}

const report = {
  schemaVersion: 1,
  package: '@fluentic/style',
  version: JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')).version,
  tools: { vite: require('vite/package.json').version, gzipLevel: 9 },
  // Record the exact retained exports and externals so measurements remain comparable.
  entries,
  externalized: [...externalDeps].sort(),
  rows,
};
if (args.includes('--check')) checkRuntimeBudget(rows);
if (args.length) {
  const documentation = ['docs/content/src/content/docs', 'docs/basic/docs'].map((root) =>
    join(workspaceRoot, root, 'benchmark/bundle-size.mdx')
  );
  const markdown = renderReport(report);
  syncReportFiles([
    [join(workspaceRoot, 'reports/bundle-size.json'), JSON.stringify(report, null, 2) + '\n'],
    [
      join(workspaceRoot, 'reports/bundle-size.md'),
      '<!-- dprint-ignore-file -->\n# Bundle size report\n\nGenerated by `pnpm report:bundle:update`. Do not edit measured values manually.\n\n' +
      markdown,
    ],
    ...documentation.map((path) => [path, replaceReport(readFileSync(path, 'utf8'), markdown)]),
  ], args.includes('--check'));
  console.log(args.includes('--check') ? 'Bundle reports are current.' : 'Updated bundle reports and documentation.');
}
printTable(rows);
console.log(`\nMinified bundles written to ${reportRoot}`);

function collectGraph(entries) {
  const files = new Set();
  const externals = new Set();
  const queue = [...entries];

  while (queue.length > 0) {
    const file = queue.pop();
    if (!file || files.has(file) || !existsSync(file)) {
      continue;
    }

    files.add(file);
    const source = readFileSync(file, 'utf8');

    for (const specifier of readSpecifiers(source)) {
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const resolved = resolveLocalImport(file, specifier);
        if (resolved) {
          queue.push(resolved);
        }
      } else {
        externals.add(specifier);
      }
    }
  }

  return { files, externals };
}

function readSpecifiers(source) {
  const specs = [];
  importPattern.lastIndex = 0;

  for (const match of source.matchAll(importPattern)) {
    specs.push(match[1] || match[2]);
  }

  return specs;
}

function resolveLocalImport(fromFile, specifier) {
  const base = specifier.startsWith('/')
    ? specifier
    : resolve(dirname(fromFile), specifier);

  const candidates = extname(base)
    ? [base]
    : [
      `${base}.js`,
      `${base}.mjs`,
      join(base, 'index.js'),
      join(base, 'index.mjs'),
    ];

  return candidates.find((candidate) => existsSync(candidate));
}

async function minifyBundle(name, imports) {
  const outDir = join(reportRoot, slug(name));
  const entryFile = join(reportRoot, `${slug(name)}.entry.js`);

  writeFileSync(
    entryFile,
    imports.map(([entry, names], index) => {
      const imported = names.map((name) => `${name} as entry${index}_${name}`).join(', ');

      return `import { ${imported} } from ${JSON.stringify(entry)};`;
    }).join('\n') + '\n' +
      `globalThis.__fluenticBundleReport = [${
        imports.flatMap(([, names], index) => names.map((name) => `entry${index}_${name}`)).join(', ')
      }];\n`,
  );

  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir,
      emptyOutDir: true,
      minify: true,
      sourcemap: false,
      rollupOptions: {
        input: entryFile,
        external: (id) => externalDeps.has(id),
        treeshake: true,
        output: {
          format: 'esm',
          entryFileNames: 'bundle.js',
          chunkFileNames: 'chunk-[hash].js',
        },
      },
    },
  });

  const files = readdirSync(outDir)
    .filter((file) => file.endsWith('.js'))
    .map((file) => join(outDir, file));

  return {
    raw: files.reduce((total, file) => total + statSync(file).size, 0),
    gzip: gzipSize(Buffer.concat(files.map((file) => readFileSync(file)))),
  };
}

function gzipSize(buffer) {
  return gzipSync(buffer, { level: 9 }).length;
}

function slug(value) {
  return value.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
}

function printTable(values) {
  const columns = [
    ['entry', (row) => row.name],
    ['graph raw', (row) => formatBytes(row.graphRaw)],
    ['graph gzip', (row) => formatBytes(row.graphGzip)],
    ['min raw', (row) => formatBytes(row.minRaw)],
    ['min gzip', (row) => formatBytes(row.minGzip)],
    ['files', (row) => String(row.files)],
    ['externals', (row) => row.deps],
  ];

  const table = [
    Object.fromEntries(columns.map(([label]) => [label, label])),
    ...values.map((row) => Object.fromEntries(columns.map(([label, read]) => [label, read(row)]))),
  ];

  const widths = Object.keys(table[0]).map((key) => Math.max(...table.map((row) => row[key].length)));

  for (const [index, row] of table.entries()) {
    const line = Object.values(row)
      .map((value, columnIndex) => value.padEnd(widths[columnIndex]))
      .join('  ');
    console.log(line);

    if (index === 0) {
      console.log(widths.map((width) => '-'.repeat(width)).join('  '));
    }
  }
}
