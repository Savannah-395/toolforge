import test from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync, spawn } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  existsSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const cli = resolve('dist/toolforge.cjs');
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolforge client '));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}
const run = (...args) =>
  execFileSync(process.execPath, args, { encoding: 'utf8', stdio: 'pipe', timeout: 10000 });

test('all six MCP snippets match the extracted setup command and respect the selected tools', async (t) => {
  const dir = temporary(t);
  run(
    cli,
    'generate',
    'examples/inventory-crud.yaml',
    '--name',
    'stock-api',
    '--policy',
    'examples/policy.json',
    '-o',
    dir,
  );
  const setup = join(dir, 'setup.cjs');
  const expected = { command: process.execPath, args: [join(realpathSync(dir), 'mcp.cjs')] };
  for (const id of ['codex', 'claude-desktop', 'claude-code', 'cursor', 'vscode', 'openclaw']) {
    const text = run(setup, id);
    assert.equal(text, run(cli, 'client', id, '-o', dir));
    if (id === 'codex') {
      assert.equal(
        text,
        '[mcp_servers.stock-api]\ncommand = ' +
          JSON.stringify(expected.command) +
          '\nargs = ' +
          JSON.stringify(expected.args) +
          '\n',
      );
      continue;
    }
    const config = JSON.parse(text);
    const entry =
      id === 'vscode' || id === 'claude-code' ? { type: 'stdio', ...expected } : expected;
    const servers = { 'stock-api': entry };
    assert.deepEqual(
      config,
      id === 'openclaw'
        ? { mcp: { servers } }
        : id === 'vscode'
          ? { servers }
          : { mcpServers: servers },
    );
  }
  const { mcpServers } = JSON.parse(run(setup, 'cursor'));
  const client = new Client({ name: 'toolforge-config-test', version: '1' });
  try {
    await client.connect(new StdioClientTransport({ ...mcpServers['stock-api'], env: {} }));
    assert.deepEqual(
      (await client.listTools()).tools.map((tool) => tool.name),
      ['get-stock', 'adjust-stock'],
    );
    const out = await client.callTool({
      name: 'adjust-stock',
      arguments: { sku: 'A001', 'x-tenant-id': 'T01', body: { delta: 5 } },
    });
    assert.equal(JSON.parse(out.content[0].text).mode, 'preview');
  } finally {
    await client.close();
  }
});

test('configuration writes are opt-in, exclusive and disabled with no MCP tools', (t) => {
  const dir = temporary(t),
    file = join(dir, 'mcp.json'),
    setup = join(dir, 'setup.cjs');
  run(cli, 'generate', 'examples/erp-v1.json', '-o', dir);
  assert.throws(() => run(setup, 'unknown'), /Choose a client/);
  assert.throws(() => run(setup, 'cursor', '--node', 'relative/node'), /absolute path/);
  run(setup, 'vscode', '--node', 'node', '--write', file);
  const saved = readFileSync(file, 'utf8');
  assert.equal(saved, run(setup, 'vscode', '--node', 'node'));
  assert.throws(() => run(cli, 'client', 'cursor', '-o', dir, '--write', file), /EEXIST/);
  assert.equal(readFileSync(file, 'utf8'), saved);
  const policy = join(dir, 'cli-only.json');
  writeFileSync(
    policy,
    JSON.stringify({ 'get-stock': { mode: 'allow', cli: true, skill: false, mcp: false } }),
  );
  run(cli, 'generate', 'examples/erp-v1.json', '-o', dir, '--policy', policy);
  assert.throws(() => run(setup, 'codex'), /No enabled MCP/);
});

test(
  'npx can launch the packed tarball outside the repository with an empty offline cache',
  { timeout: 45000, skip: process.platform === 'win32' },
  async (t) => {
    const dir = temporary(t),
      { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
    const pkg = name + '-' + version + '.tgz';
    const prepared = process.env.TOOLFORGE_TEST_TARBALL;
    if (prepared) copyFileSync(prepared, join(dir, pkg));
    else
      execFileSync(
        'npm',
        ['pack', '--ignore-scripts', '--offline', '--silent', '--pack-destination', dir],
        { stdio: 'pipe' },
      );
    const args = ['--yes', '--offline', '--cache', join(dir, 'cache'), './' + pkg];
    const options = { cwd: dir, env: { ...process.env, npm_config_update_notifier: 'false' } };
    assert.equal(
      execFileSync('npx', [...args, '--version'], {
        ...options,
        encoding: 'utf8',
        timeout: 15000,
      }).trim(),
      version,
    );
    const child = spawn('npx', [...args, 'studio', '--no-open', '--port', '0'], {
      ...options,
      stdio: ['ignore', 'pipe', 'inherit'],
      detached: true,
    });
    const exited = once(child, 'exit');
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null && child.pid) {
        process.kill(-child.pid, 'SIGTERM');
        await exited;
      }
    });
    const [chunk] = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(15000) }),
      exited.then(([code]) => ['Exit ' + code]),
    ]);
    const address = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
    assert.ok(address, chunk.toString());
    assert.deepEqual(await (await fetch(address + 'healthz')).json(), { ok: true });
    assert.equal(await (await fetch(address)).text(), readFileSync('dist/studio.html', 'utf8'));
    assert.equal(existsSync(join(dir, 'node_modules')), false);
  },
);
