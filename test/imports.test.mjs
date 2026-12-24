import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const read = (path) => readFileSync(path, 'utf8');
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolforge-v4-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'generated');
  const file = (name, obj) => {
    const path = join(dir, name);
    writeFileSync(path, typeof obj === 'string' ? obj : JSON.stringify(obj));
    return path;
  };
  function run(status, bin, args, input) {
    const r = spawnSync(process.execPath, [bin, ...args], {
      env: {},
      input,
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(r.status, status, (r.stderr || r.stdout).slice(0, 512));
    return status === 1 ? r.stderr : r.stdout;
  }
  const tf = (status, args, input) =>
    run(status, 'dist/toolforge.cjs', [...args, '-o', out], input);
  const generate = (source, ...args) => JSON.parse(tf(0, ['generate', source, '--json', ...args]));
  const cli = (status, ...args) => run(status, join(out, 'cli.cjs'), args);
  return { out, tf, file, generate, cli, run, verify: () => JSON.parse(tf(0, ['test', '--json'])) };
}
test('cURL from file and stdin becomes a parameterized tool without command arguments or credentials', (t) => {
  const { generate, verify, tf, out, cli } = setup(t);
  const arg =
    read('examples/stock.curl').trim() +
    " -H 'Authorization: Bearer remove-me' -b 'session=private-cookie'";
  const report = JSON.parse(tf(0, ['generate', '-', '--json'], arg));
  assert.equal(report.format, 'cURL');
  assert.equal(report.operations[0], 'post-stock-a001');
  assert.equal(verify().ok, true);
  const data = JSON.parse(
    cli(
      0,
      'post-stock-a001',
      '--warehouse=East & West',
      '--x-tenant-id=T02',
      '--body={"delta":23}',
    ),
  );
  assert.deepEqual(data.request, {
    method: 'POST',
    path: '/stock/A001?warehouse=East+%26+West',
    bearer: true,
    headers: { 'X-Tenant-Id': 'T02', 'Content-Type': 'application/json' },
    body: { delta: 23 },
  });
  for (const f of Object.keys(JSON.parse(read(join(out, '.toolforge.json'))).files)) {
    assert.doesNotMatch(read(join(out, f)), /remove-me|private-cookie|WH01|T01\b/);
  }
  assert.equal(generate('examples/stock.curl').format, 'cURL');
});
test('cURL rejects shell syntax, file references, multiple URLs and sensitive query values', (t) => {
  const { tf, out } = setup(t);
  for (const text of [
    'curl https://example.org | more',
    'curl -d @a.json https://example.org',
    'curl https://example.org https://example.com',
    'curl "https://example.org/$PATH"',
    'curl "https://example.org?api_key=private-demo"',
    'curl -XTRACE https://example.org',
    'curl -H "Authorization: Basic private-demo" https://example.org',
    'curl https://example.org -d not-json',
  ]) {
    const msg = tf(1, ['generate', '-'], text);
    assert.doesNotMatch(msg, /private-demo/);
    assert.equal(existsSync(out), false);
  }
});
test('OpenAPI 3.1 resolves nullable unions, const, parameter overrides and local schema references', (t) => {
  const { generate, verify, cli } = setup(t);
  assert.equal(generate('examples/stock-31.yaml').format, 'OpenAPI 3.1.1');
  const body = { delta: 1, unit: 'pcs', note: null, operator: null };
  assert.deepEqual(
    JSON.parse(cli(0, 'adjust-stock', '--sku=A', '--body=' + JSON.stringify(body))).request.body,
    body,
  );
  assert.match(cli(1, 'adjust-stock', '--sku=A', '--body={"delta":4,"unit":"wrong"}'), /allowed/);
  assert.match(
    cli(1, 'adjust-stock', '--sku=A', '--body={"delta":100,"unit":"pcs"}'),
    /outside range/,
  );
  assert.equal(verify().tools, 2);
});
test('Swagger 2.0 maps basePath, in:body, global path parameters, definitions and header API key', (t) => {
  const { generate, verify, cli, file, tf } = setup(t);
  assert.equal(generate('examples/stock-swagger.yaml').format, 'Swagger 2.0');
  assert.deepEqual(JSON.parse(cli(0, 'adjust-stock', '--sku=A/9', '--body={"delta":2}')).request, {
    method: 'POST',
    path: '/v2/stock/A%2F9',
    bearer: false,
    apiKey: 'X-API-Key',
    headers: { 'Content-Type': 'application/json' },
    body: { delta: 2 },
  });
  assert.equal(verify().ok, true);
  assert.match(
    tf(1, [
      'generate',
      file('form.yaml', read('examples/stock-swagger.yaml').replace('in: body', 'in: formData')),
    ]),
    /formData/,
  );
});
test('target policy controls help, direct invocation, copied Skill, MCP listings and live calls', async (t) => {
  const { generate, verify, cli, out, run, tf, file } = setup(t);
  const spec = 'examples/inventory-crud.yaml';
  const { channels } = generate(spec, '--policy', 'examples/policy.json');
  assert.deepEqual(channels.mcp, ['get-stock', 'adjust-stock']);
  assert.deepEqual(channels.skill, ['get-stock', 'set-stock']);
  assert.deepEqual(channels.cli, ['get-stock', 'adjust-stock', 'set-stock', 'update-stock']);
  assert.match(cli(1, 'delete-stock', '--help'), /Unknown operation/);
  assert.doesNotMatch(cli(0, '--help'), /delete-stock/);
  assert.match(
    cli(
      1,
      'set-stock',
      '--sku=A',
      '--x-tenant-id=T',
      '--body={"quantity":3}',
      '--live',
      '--confirm',
    ),
    /preview only/,
  );
  const skill = join(out, 'skills', 'inventory-crud');
  for (const name of [
    'SKILL.md',
    'references/commands.md',
    'scripts/contract.json',
    'references/examples.json',
  ])
    assert.doesNotMatch(read(join(skill, name)), /adjust-stock|delete-stock|update-stock/);
  assert.match(
    run(1, join(skill, 'scripts/cli.cjs'), ['adjust-stock', '--help']),
    /Unknown operation/,
  );
  assert.equal(verify().ok, true);
  assert.deepEqual(generate(spec).channels, channels);
  const c = new Client({ name: 'v4-client', version: '1' });
  t.after(() => c.close());
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(out, 'mcp.cjs'), '--live', '--allow-writes'],
      env: {},
    }),
  );
  assert.deepEqual(
    (await c.listTools()).tools.map((t) => t.name),
    channels.mcp,
  );
  const result = await c.callTool({
    name: 'set-stock',
    arguments: { sku: 'A', 'x-tenant-id': 'T', body: { quantity: 10 }, confirm: true },
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Unknown operation/);
  for (const invalid of [
    { 'adjust-stock': { mode: 'allow' } },
    { 'get-stock': { cli: 'yes' } },
    { other: {} },
    { 'get-stock': { admin: true } },
  ]) {
    assert.match(
      tf(1, ['generate', spec, '--policy', file('bad.json', invalid)]),
      /policy|require confirm/,
    );
  }
});
test('policy defaults deny missing operations, allow a confirmed GET and restrict DELETE to preview', (t) => {
  const { generate, file, cli, verify } = setup(t);
  const spec = 'examples/inventory-crud.yaml';
  generate(spec);
  assert.match(
    cli(1, 'delete-stock', '--sku=A', '--x-tenant-id=T', '--live', '--confirm'),
    /preview only/,
  );
  const { channels } = generate(
    spec,
    '--policy',
    file('read-only.json', { 'get-stock': { mode: 'confirm', mcp: false } }),
  );
  assert.deepEqual(channels, { cli: ['get-stock'], mcp: [], skill: ['get-stock'] });
  assert.match(cli(1, 'get-stock', '--sku=A', '--x-tenant-id=T', '--live'), /--confirm/);
  assert.equal(verify().ok, true);
});
test('new or repointed writes fail check and cannot silently join an existing output', (t) => {
  const { tf, out, generate, file } = setup(t);
  const spec = JSON.parse(read('examples/erp-v1.json'));
  const path = spec.paths['/stock/{sku}'];
  const write = path.post;
  delete path.post;
  generate(file('before.json', spec));
  const before = read(join(out, '.toolforge.json'));
  const upgrade = 'examples/erp-v1.json';
  const report = JSON.parse(tf(2, ['check', upgrade, '--json']));
  assert.ok(report.findings.some((f) => f.operation === 'adjust-stock' && f.kind === 'review'));
  assert.match(tf(1, ['generate', upgrade]), /--approve-writes adjust-stock/);
  assert.equal(read(join(out, '.toolforge.json')), before);
  assert.ok(
    generate(upgrade, '--approve-writes', 'adjust-stock').channels.cli.includes('adjust-stock'),
  );
  spec.paths['/inventory/{sku}'] = { put: write };
  assert.match(tf(1, ['generate', file('reroute.json', spec)]), /--approve-writes adjust-stock/);
});
