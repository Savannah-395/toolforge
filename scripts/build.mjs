import { build } from 'esbuild';
import { readFileSync, writeFileSync, chmodSync, readdirSync } from 'node:fs';

const licenses = new Map();
for (const [input, output] of [
  ['runtime', 'runtime'],
  ['main', 'toolforge'],
]) {
  const outfile = 'dist/' + output + '.cjs';
  const built = await build({
    entryPoints: ['src/' + input + '.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    minify: true,
    legalComments: 'inline',
    metafile: true,
    banner: input === 'main' ? { js: '#!/usr/bin/env node' } : {},
  });
  if (input === 'main') chmodSync(outfile, 0o755);
  for (const file of Object.keys(built.metafile.inputs)) {
    const root = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (!root || licenses.has(root)) continue;
    const pkg = JSON.parse(readFileSync(root + '/package.json', 'utf8'));
    const legal = readdirSync(root).filter((f) => /^(licen[cs]e|notice|copying)(\..*)?$/i.test(f));
    if (!legal.length) throw new Error('Missing notice: ' + root);
    licenses.set(
      root,
      pkg.name +
        ' ' +
        pkg.version +
        '\n' +
        legal.map((f) => readFileSync(root + '/' + f, 'utf8')).join('\n'),
    );
  }
}
writeFileSync(
  'dist/LICENSES.txt',
  ['ToolForge', readFileSync('LICENSE', 'utf8'), ...[...licenses.values()].sort()].join('\n\n'),
);
await import('./studio.mjs');
