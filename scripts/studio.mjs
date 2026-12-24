import { build } from 'esbuild';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const text = (path) => readFileSync(path, 'utf8');
const bundle = await build({
  entryPoints: ['web/index.tsx'],
  write: false,
  metafile: true,
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  define: {
    'process.env.NODE_ENV': '"production"',
    __RUNTIME__: JSON.stringify(text('dist/runtime.cjs')),
    __LICENSES__: JSON.stringify(text('dist/LICENSES.txt')),
  },
});
const licenses = new Set(['@fontsource-variable/geist', '@fontsource-variable/geist-mono']);
for (const path of Object.keys(bundle.metafile.inputs)) {
  const mod = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (mod) licenses.add(mod[1]);
}
const notices = Array.from(licenses)
  .map((name) => {
    const root = 'node_modules/' + name;
    const file = readdirSync(root).find((n) => /^license(\..*)?$/i.test(n));
    if (!file) throw Error('Missing license for ' + name);
    return name + '\n' + text(root + '/' + file);
  })
  .join('\n');
const font = (family, file) =>
  `@font-face{font-family:${family};src:url(data:font/woff2;base64,${readFileSync('node_modules/@fontsource-variable/' + file + '/files/' + file + '-latin-wght-normal.woff2').toString('base64')}) format('woff2');font-style:normal;font-weight:100 900;font-display:swap}`;
const clean = (s) => s.replaceAll(/<\/script/gi, '<\\/script');
writeFileSync(
  'dist/studio.html',
  `<!doctype html><html lang="en" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*">
<title>ToolForge Studio</title>
<style>${font('Geist', 'geist')}${font('GeistMono', 'geist-mono')}${text('web/style.css')}</style>
</head><body><div id="root"></div><script type="text/plain" id="licenses">${clean(notices)}</script><script>${clean(bundle.outputFiles[0].text)}</script></body></html>`,
);
