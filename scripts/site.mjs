import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const dir = mkdtempSync(join(tmpdir(), 'toolforge-site-'));
const meta = JSON.parse(readFileSync('package.json', 'utf8'));
const client = new Client({ name: 'toolforge-site', version: meta.version });
const invoke = (...args) => execFileSync(process.execPath, args, { encoding: 'utf8' });
const read = (path) => readFileSync(join(dir, path), 'utf8');
const output = 'public/';
mkdirSync(output, { recursive: true });
try {
  invoke(
    'dist/toolforge.cjs',
    'generate',
    'examples/inventory-crud.yaml',
    '--name',
    'inventory',
    '-o',
    dir,
  );
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve(dir, 'mcp.cjs')],
      env: {},
    }),
  );
  const tool = (await client.listTools()).tools.find((t) => t.name === 'get-stock');
  const cli = ['get-stock', '--sku=A001', '--x-tenant-id=T01'];
  const checked = JSON.parse(invoke(join(dir, 'cli.cjs'), ...cli));
  if (!tool || checked.request.path !== '/stock/A001' || checked.mode !== 'preview')
    throw Error('Unexpected preview');
  const doc = read('skills/inventory/references/commands.md');
  const skill = doc.slice(doc.indexOf('## get-stock'), doc.indexOf('\n## adjust-stock')).trim();
  if (!skill.includes('node scripts/cli.cjs get-stock')) throw Error('Skill preview unavailable');
  const samples = [
    { file: 'mcp.cjs', text: JSON.stringify(tool, null, 2) },
    { file: 'cli.cjs', text: 'node cli.cjs ' + cli.join(' \\\n  ') },
    { file: 'references/commands.md', text: skill },
  ];
  writeFileSync(
    output + 'samples.js',
    'window.toolforgeSamples = ' + JSON.stringify(samples) + ';\n',
  );
} finally {
  await client.close();
  rmSync(dir, { recursive: true, force: true });
}
for (const file of [
  'index.html',
  'app.js',
  'style.css',
  'forge.svg',
  'mark.svg',
  'demo.mp4',
  'demo-zh.mp4',
  'en.vtt',
  'zh.vtt',
  'cover.png',
])
  copyFileSync('site/' + file, output + file);
for (const [family, key] of [
  ['geist', 'geist'],
  ['geist-mono', 'mono'],
]) {
  const folder = 'node_modules/@fontsource-variable/' + family + '/';
  copyFileSync(folder + 'files/' + family + '-latin-wght-normal.woff2', output + key + '.woff2');
  copyFileSync(folder + 'LICENSE', output + key + '-LICENSE.txt');
}
copyFileSync('dist/studio.html', output + 'studio.html');
copyFileSync('docs/studio.png', output + 'studio.png');
writeFileSync(output + '.nojekyll', '');
console.log('Built static site and live examples in public/');
