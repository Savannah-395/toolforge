import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

// Build from a checkout. Never include untracked project data, generated bundles or a developer's .env.
const { version, name } = JSON.parse(readFileSync('package.json', 'utf8'));
const zip = 'ToolForge-v' + version + '.zip',
  tar = name + '-' + version + '.tgz',
  html = 'ToolForge-Studio.html';
const dest = (file) => 'release/' + file;
const files = Object.create(null);
function add(path, from = path) {
  const stat = lstatSync(from);
  if (!stat.isFile() || /(^|\/)\.env/.test(path)) throw Error('Unexpected release input ' + path);
  files['ToolForge/' + path] = [
    readFileSync(from),
    { os: 3, attrs: (stat.mode & 0o111 ? 0o100755 : 0o100644) << 16 },
  ];
}
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
for (const path of tracked) add(path);
for (const path of ['toolforge.cjs', 'runtime.cjs', 'LICENSES.txt', 'studio.html'])
  add('dist/' + path);
mkdirSync('release', { recursive: true });
execFileSync(
  process.execPath,
  [
    process.env.npm_execpath,
    'pack',
    '--ignore-scripts',
    '--offline',
    '--pack-destination',
    'release',
  ],
  { stdio: 'inherit' },
);
add(tar, dest(tar));
writeFileSync(dest(zip), zipSync(files, { level: 7 }));
copyFileSync('dist/studio.html', dest(html));
const movie = 'ToolForge-Demo.mp4';
const chineseMovie = 'ToolForge-Demo-ZH.mp4';
copyFileSync('site/demo.mp4', dest(movie));
copyFileSync('site/demo-zh.mp4', dest(chineseMovie));
const checksums = [zip, tar, html, movie, chineseMovie]
  .map(
    (file) =>
      createHash('sha256')
        .update(readFileSync(dest(file)))
        .digest('hex') +
      '  ' +
      file +
      '\n',
  )
  .join('');
writeFileSync(dest('SHA256SUMS'), checksums);
console.log(checksums);
