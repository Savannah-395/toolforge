import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, parse } from 'node:path';
import { checkName, example, type Contract, type Example } from './model.js';

const metadata = '.toolforge.json';
interface State {
  format: 1;
  name: string;
  only: string[];
  files: Record<string, string>;
}

const json = (data: unknown) => JSON.stringify(data, null, 2) + '\n';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const read = (path: string) => readFileSync(path, 'utf8');
import { layout, render as buildFiles } from './templates.js';
function render(c: Contract, rows: Example[]) {
  return buildFiles(
    c,
    rows,
    read(join(__dirname, 'runtime.cjs')),
    read(join(__dirname, 'LICENSES.txt')),
  );
}

// Never execute a bundle just because it contains a self-consistent manifest.
// Restrict test subprocesses to the entry points and runtime built into this generator.
export function assertRunnable(dir: string, contract: Contract) {
  const p = layout(contract.name);
  const expected = render(contract, contract.operations.map(example));
  for (const name of [
    'cli.cjs',
    'mcp.cjs',
    'setup.cjs',
    p.runtime,
    p.contract,
    'contract.json',
    'examples.json',
    'policy.json',
    p.skillCli,
    p.commands,
    p.examples,
    p.skill + '/SKILL.md',
  ]) {
    if (read(file(dir, name)) !== expected[name])
      throw new Error('Bundle differs from current generator. Regenerate before testing: ' + name);
  }
}

function stat(path: string) {
  const result = lstatSync(path, { throwIfNoEntry: false });
  if (result?.isSymbolicLink()) throw new Error('Refusing symbolic link ' + path);
  return result;
}

function file(root: string, relative: string) {
  if (
    !/^[A-Za-z0-9._/-]+$/.test(relative) ||
    relative.split('/').some((p) => !p || p === '..' || p === '.')
  ) {
    throw new Error('Invalid bundle path');
  }
  stat(root);
  let current = root;
  for (const part of relative.split('/')) {
    current = join(current, part);
    stat(current);
  }
  return current;
}

function stateAt(dir: string): State | undefined {
  const meta = file(dir, metadata);
  if (!stat(meta)) return;
  const state: State = JSON.parse(read(meta));
  if (state.format !== 1 || !state.files || !Array.isArray(state.only))
    throw new Error('Invalid ToolForge manifest');
  checkName(state.name);
  return state;
}

function verifyManaged(dir: string, state: State) {
  for (const [name, hash] of Object.entries(state.files)) {
    const path = file(dir, name);
    if (!stat(path)?.isFile() || digest(read(path)) !== hash) {
      throw new Error(
        `Managed file missing or edited: ${name}. Back up edits and regenerate in a clean directory.`,
      );
    }
  }
}

export function load(dir: string) {
  const state = stateAt(dir);
  if (!state) throw new Error(`No ToolForge bundle in ${dir}. Run generate first.`);
  verifyManaged(dir, state);
  const p = layout(state.name);
  for (const key of [
    'cli.cjs',
    'mcp.cjs',
    p.skillCli,
    p.contract,
    p.runtime,
    p.examples,
    p.commands,
    p.skill + '/SKILL.md',
  ]) {
    if (!Object.hasOwn(state.files, key)) throw new Error('Incomplete bundle: ' + key);
  }
  if (!stat(file(dir, p.rules))?.isFile()) throw new Error('Missing manual rules: ' + p.rules);
  const split = Object.hasOwn(state.files, 'contract.json');
  if (
    split &&
    (!Object.hasOwn(state.files, 'examples.json') || !Object.hasOwn(state.files, 'policy.json'))
  )
    throw new Error('Incomplete bundle policy or examples');
  const contract: Contract = JSON.parse(read(file(dir, split ? 'contract.json' : p.contract)));
  if (contract.name !== state.name || contract.format !== 1)
    throw new Error('Inconsistent bundle metadata');
  for (const op of contract.operations) op.method ??= 'GET';
  const rows: Example[] = JSON.parse(read(file(dir, split ? 'examples.json' : p.examples)));
  return { state, p, contract, rows };
}

export function generate(out: string, contract: Contract, only: string[], seedRules?: string) {
  const root = resolve(out);
  if (root === parse(root).root) throw new Error('Use a dedicated output directory');
  const prev = stateAt(root);
  if (prev) {
    if (prev.name !== contract.name)
      throw new Error(`Directory already belongs to ${prev.name}. Use another directory.`);
    verifyManaged(root, prev);
  }
  const files = render(contract, contract.operations.map(example));
  const state: State = { format: 1, name: contract.name, only, files: {} };
  const pending = new Map<string, string>();
  for (const [relative, value] of Object.entries(files)) {
    const path = file(root, relative);
    if (stat(path) && !Object.hasOwn(prev?.files ?? {}, relative)) {
      throw new Error(`Will not replace unmanaged file: ${relative}`);
    }
    state.files[relative] = digest(value);
    if (state.files[relative] !== prev?.files[relative]) pending.set(path, value);
  }
  const manual = file(root, layout(contract.name).rules);
  if (!stat(manual))
    pending.set(
      manual,
      seedRules ??
        '# Local rules\n\nUse the caller’s scope. Ask for missing context before making a live request.\n',
    );
  else if (!stat(manual)?.isFile()) throw new Error('Invalid local rules file');
  const meta = file(root, metadata);
  if (!prev || read(meta) !== json(state)) pending.set(meta, json(state));
  for (const [dest, data] of pending) {
    mkdirSync(dirname(dest), { recursive: true });
    const tmp = dest + '.' + randomUUID() + '.tmp';
    writeFileSync(tmp, data, { flag: 'wx', mode: data.startsWith('#!') ? 0o755 : 0o644 });
    renameSync(tmp, dest);
  }
  return {
    directory: root,
    name: state.name,
    operations: contract.operations.map((op) => op.id),
    filesUpdated: pending.size,
    rules: layout(contract.name).rules,
  };
}
