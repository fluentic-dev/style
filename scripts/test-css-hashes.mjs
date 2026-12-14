import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const examples = resolve(dirname(fileURLToPath(import.meta.url)), '../examples');

function check(name, { split = true, marker = true, global = true, webpack = false } = {}) {
  const next = name === 'nextjs';
  const base = next ? examples : join(examples, 'bundlers');
  const sample = join(base, name);
  const root = mkdtempSync(join(base, 'css-hash-'));
  const write = (file, text) => writeFileSync(join(root, file), text);
  const copy = (file) => cpSync(join(sample, file), join(root, file), { recursive: true });
  const dist = join(root, next ? '.next' : 'dist');
  const read = (file) => readFileSync(join(dist, file), 'utf8');
  try {
    symlinkSync(join(sample, 'node_modules'), join(root, 'node_modules'), 'junction');
    copy('package.json');
    copy('tsconfig.json');
    mkdirSync(join(root, next ? 'app' : 'src'));
    if (next) {
      copy('lib');
      copy('next.config.mjs');
      write(
        'app/layout.jsx',
        'export default function Layout({children}){return <html><body>{children}</body></html>}',
      );
    } else {
      copy('index.html');
      write('src/global.css', 'body{margin:0}');
      if (name === 'vite') {
        write('src/lazy.js', "import './lazy.css'; console.log('lazy')");
        write('src/lazy.css', '.lazy{color:red}');
        write(
          'vite.config.mjs',
          `
          import { plugin } from '@fluentic/style/plugin/vite';
          const style = plugin({ cssOutput: { minify: true } });
          if (!${marker}) delete style.transformIndexHtml;
          export default {
            plugins: [style],
            build: {
              cssCodeSplit: ${split}, manifest: true,
              rollupOptions: { output: { assetFileNames: 'static/[name]-[hash:10][extname]' } }
            }
          };
        `,
        );
      } else if (name !== 'parcel') {
        const file = name + '.config.mjs';
        // The sample Webpack and Rspack configs use fixed CSS names by default.
        const config = readFileSync(join(sample, file), 'utf8');
        write(
          file,
          config
            .replace('new MiniCssExtractPlugin()', "new MiniCssExtractPlugin({ filename: '[name].[contenthash].css' })")
            .replace(
              'clean: true,',
              name === 'rspack' ? "clean: true, cssFilename: '[name].[contenthash].css'," : 'clean: true,',
            ),
        );
      }
    }

    function build(width, message = 'hello') {
      rmSync(dist, { recursive: true, force: true });
      const style = `import { style } from '@fluentic/style'; const icon = style({width:'${width}px'});`;
      if (next) {
        write('app/page.jsx', style + 'export default function Page(){return <div css={icon}/>;}');
      } else {
        write(
          'src/main.tsx',
          [
            global ? "import './global.css';" : '',
            style,
            `console.log(icon, '${message}');`,
            name === 'vite' ? "window.loadLazy = () => import('./lazy.js');" : '',
          ].join('\n'),
        );
      }
      const script = next ? webpack ? 'build:webpack' : 'build:turbo' : 'build';
      execFileSync('pnpm', ['run', script], {
        cwd: root,
        env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', FLUENTIC_STYLE_MODE: 'plugin' },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const html = read(next ? 'server/app/index.html' : 'index.html');
      const files = readdirSync(dist, { recursive: true });
      const sheets = files.filter((file) => file.endsWith('.css') && html.includes(file.replaceAll('\\', '/')));
      const file = sheets.find((path) => read(path).includes(width + 'px'));
      assert.ok(file, `${name} missing extracted CSS in HTML-linked assets: ${sheets}`);
      const css = read(file);
      assert.doesNotMatch(css, /__fluentic_style_css_marker__/);
      if (name === 'vite') {
        assert.match(css, /body\s*\{/);
        const manifest = JSON.parse(read('.vite/manifest.json'));
        assert.ok(Object.values(manifest).some((entry) => entry.file === file || entry.css?.includes(file)));
        for (const asset of files.filter((path) => path.endsWith('.js'))) {
          for (const [url] of read(asset).matchAll(/static\/[\w.-]+\.css/g)) assert.ok(files.includes(url), url);
        }
        assert.equal(files.filter((path) => path.endsWith('.css')).length, split ? 2 : 1);
      }
      return { file, css };
    }

    const before = build(17);
    const after = build(19);
    assert.notEqual(before.css, after.css);
    assert.notEqual(before.file, after.file, name + ' reused a stale CSS URL');
    if (name === 'vite' || name === 'farm') {
      assert.deepEqual(build(19), after);
      assert.deepEqual(build(19, 'changed'), after);
    }
    console.log('CSS hash passed', name, { split, marker, global, webpack });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

for (const split of [true, false]) {
  for (const marker of [true, false]) check('vite', { split, marker });
}
check('farm');
check('farm', { global: false });
for (const name of ['webpack', 'rspack', 'parcel', 'nextjs']) check(name);
check('nextjs', { webpack: true });
