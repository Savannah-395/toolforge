import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const v1 = 'examples/erp-v1.json',
  v2 = 'examples/erp-v2.json';
const read = (path) => readFileSync(path, 'utf8');
function run(code, ...args) {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 20000 });
  assert.equal(
    result.status,
    code,
    JSON.stringify({ args, stdout: result.stdout, stderr: result.stderr, error: result.error }),
  );
  return code === 1 ? result.stderr : result.stdout;
}
const tf = (code, ...args) => run(code, 'dist/toolforge.cjs', ...args);
function setup(t) {
  const parent = mkdtempSync(join(tmpdir(), 'toolforge tests '));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const out = join(parent, 'bundle');
  const gen = (spec = v1, ...args) => tf(0, 'generate', spec, '-o', out, '--name', 'erp', ...args);
  const invoke = (code, ...args) => run(code, join(out, 'cli.cjs'), ...args);
  const fixture = (patch) => {
    const obj = JSON.parse(read(v1));
    patch(obj, obj.paths['/stock/{sku}'].get);
    const file = join(parent, 'fixture.json');
    writeFileSync(file, JSON.stringify(obj));
    return file;
  };
  return { parent, out, gen, invoke, fixture };
}

test('demo demonstrates a breaking change, without overwriting v1', (t) => {
  const { out } = setup(t);
  const result = JSON.parse(tf(0, 'demo', '-o', out, '--json'));
  assert.equal(result.ok, true);
  assert.deepEqual(result.bundle.operations, ['list-warehouses', 'get-stock', 'adjust-stock']);
  assert.equal(result.tested.results.length, 4);
  assert.equal(result.upgrade.replay.filter((r) => !r.ok).length, 1);
  assert.match(result.upgrade.findings[0].detail, /warehouse/);
  assert.equal(JSON.parse(tf(0, 'check', v1, '-o', out, '--json')).ok, true);
});

test('the same generated Skill is portable, including its executable', (t) => {
  const { out, gen, parent } = setup(t);
  gen();
  const standalone = join(parent, 'local-skill');
  cpSync(join(out, 'skills/erp'), standalone, { recursive: true });
  rmSync(out, { recursive: true });
  const text = run(
    0,
    join(standalone, 'scripts/cli.cjs'),
    'get-stock',
    '--sku=101',
    '--x-tenant-id=T01',
  );
  assert.deepEqual(JSON.parse(text), {
    mode: 'preview',
    request: {
      method: 'GET',
      path: '/stock/101',
      headers: { 'X-Tenant-Id': 'T01' },
      bearer: false,
    },
  });
});

test('check is read only, returns 2 on a break, and regeneration keeps user rules', (t) => {
  const { out, gen, invoke } = setup(t);
  gen();
  const rules = join(out, 'skills/erp/references/rules.md');
  const custom = '仓库不唯一时先确认，不默认选择。\\n';
  writeFileSync(rules, custom);
  const state = read(join(out, '.toolforge.json'));
  const report = JSON.parse(tf(2, 'check', v2, '-o', out, '--json'));
  assert.equal(report.findings.length, 1);
  assert.match(report.replay[1].problem, /warehouse/);
  assert.equal(read(join(out, '.toolforge.json')), state);
  gen(v2);
  assert.equal(read(rules), custom);
  assert.match(invoke(1, 'get-stock', '--sku=A', '--x-tenant-id=T01'), /warehouse/);
  assert.equal(JSON.parse(gen(v2, '--json')).filesUpdated, 0);
  assert.equal(JSON.parse(tf(0, 'test', '-o', out, '--json')).ok, true);
  assert.match(tf(1, 'demo', '-o', out), /different bundle/);
});

test('preserves an explicit operation allowlist across updates', (t) => {
  const { out, gen, invoke } = setup(t);
  gen(v1, '--only', 'get-stock');
  assert.doesNotMatch(invoke(0, '--help'), /list-warehouses/);
  assert.match(tf(2, 'check', v2, '-o', out), /warehouse/);
  tf(0, 'generate', v2, '-o', out);
  assert.doesNotMatch(invoke(0, '--help'), /list-warehouses/);
  assert.match(tf(1, 'generate', v1, '-o', out, '--only', 'unavailable'), /missing/i);
});

test('reject invalid flags and unsupported live destinations before a request', (t) => {
  const { gen, invoke, out } = setup(t);
  gen();
  const args = ['get-stock', '--sku=A', '--x-tenant-id=T01'];
  assert.match(invoke(1, ...args, '--sku=B'), /Duplicate/);
  assert.match(invoke(1, ...args, '--unknown=1'), /unknown/i);
  assert.match(invoke(1, 'get-stock', '--sku=..', '--x-tenant-id=T'), /path segment/);
  assert.match(invoke(1, 'get-stock', '--sku=1', '--x-tenant-id=T\nBad'), /control/);
  assert.match(
    invoke(1, 'adjust-stock', '--sku=A', '--x-tenant-id=T01'),
    /Missing required argument body/,
  );
  const result = spawnSync(process.execPath, [join(out, 'cli.cjs'), ...args, '--live'], {
    env: { TOOLFORGE_BASE_URL: 'http://example.invalid' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /HTTPS/);
});

test('YAML, local references, parameter overrides and typed flags work across all surfaces', (t) => {
  const { parent, out, gen, invoke } = setup(t);
  const yaml = join(parent, 'openapi.yaml');
  writeFileSync(
    yaml,
    `openapi: 3.0.3
info: {title: Report, version: '1'}
components:
  parameters:
    limit: {name: limit, in: query, schema: {type: integer}}
paths:
  /reports/{code}:
    parameters:
      - {name: code, in: path, required: true, schema: {type: string}}
      - {$ref: '#/components/parameters/limit'}
    get:
      operationId: getReport
      parameters:
        - {name: limit, in: query, required: true, schema: {type: integer, minimum: 2, maximum: 10}}
        - {name: brief, in: query, required: true, schema: {type: boolean}}
        - {name: unit, in: query, schema: {type: string, enum: [kg, lb]}}
      responses: {'200': {description: OK}}
`,
  );
  gen(yaml);
  const args = ['get-report', '--code=A/B', '--brief=false', '--limit=2'];
  assert.equal(JSON.parse(invoke(0, ...args)).request.path, '/reports/A%2FB?limit=2&brief=false');
  assert.match(invoke(1, ...args, '--unit=g'), /allowed/);
  assert.match(invoke(1, ...args.slice(0, -1), '--limit=11'), /range/);
  assert.match(invoke(1, ...args.slice(0, -1), '--limit=5.5'), /integer/);
  assert.match(tf(0, 'test', '-o', out), /1\/1/);
});

test('a mismatched independent expected header fails the verification', (t) => {
  const { parent, out, gen } = setup(t);
  gen();
  const cases = JSON.parse(read('examples/inventory-cases.json'));
  cases[0].expected.headers = {};
  const file = join(parent, 'incorrect.json');
  writeFileSync(file, JSON.stringify(cases));
  const r = spawnSync(
    process.execPath,
    ['dist/toolforge.cjs', 'test', '-o', out, '--cases', file, '--json'],
    { encoding: 'utf8' },
  );
  assert.equal(r.status, 1);
  assert.match(JSON.parse(r.stdout).results.at(-1).problem, /differs/);
});

test('refuses to overwrite unrelated files, symlinks or edits in generated files', (t) => {
  const { out, parent, gen } = setup(t);
  writeFileSync(join(parent, 'cli.cjs'), 'owned by user');
  assert.match(tf(1, 'generate', v1, '-o', parent), /unmanaged/);
  assert.equal(read(join(parent, 'cli.cjs')), 'owned by user');
  const link = join(parent, 'link');
  symlinkSync(parent, link, 'dir');
  assert.match(tf(1, 'generate', v1, '-o', link), /symbolic/);
  gen();
  const manual = join(out, 'skills/erp/SKILL.md');
  writeFileSync(manual, 'hand written');
  assert.match(tf(1, 'generate', v2, '-o', out), /edited/);
  assert.equal(read(manual), 'hand written');
});

test('unsupported contracts stop with a diagnostic and produce no partial bundle', (t) => {
  const { out, fixture } = setup(t);
  for (const [change, pattern] of [
    [(obj) => (obj.openapi = '3.2.0'), /3\.0/],
    [(obj, get) => (get.parameters[0] = { $ref: 'https://example.invalid/p' }), /local/],
    [(obj, get) => (get.parameters[0].schema.type = 'array'), /Unsupported type/],
    [(obj, get) => (get.parameters[1].name = 'sku'), /Ambiguous/],
    [(obj, get) => (get.parameters[2].name = 'Host'), /Reserved/],
    [(obj, get) => (get.operationId = 'list-warehouses'), /Duplicate/],
    [(obj, get) => get.parameters.shift(), /Undeclared/],
  ]) {
    assert.match(tf(1, 'generate', fixture(change), '-o', out), pattern);
    assert.equal(existsSync(out), false);
  }
});

test('reports the loss of the last selected operation and offers a typed migration hint', (t) => {
  const { out, gen, fixture } = setup(t);
  gen(v1, '--only', 'get-stock');
  const report = JSON.parse(tf(2, 'check', v2, '-o', out, '--json'));
  assert.deepEqual(report.replay[0].fix, {
    cli: ['--warehouse=<string>'],
    mcp: [{ argument: 'warehouse', type: 'string' }],
    skill: 'skills/erp/references/commands.md#get-stock',
  });
  const next = fixture((obj) => delete obj.paths['/stock/{sku}']);
  const removed = JSON.parse(tf(2, 'check', next, '-o', out, '--json'));
  assert.equal(removed.ok, false);
  assert.match(removed.findings[0].detail, /removed/);
});

test('check notices a wire header change even if the CLI name is unchanged', (t) => {
  const { out, gen, fixture } = setup(t);
  gen();
  const next = fixture((obj, get) => (get.parameters[2].name = 'X_Tenant_Id'));
  const report = JSON.parse(tf(2, 'check', next, '-o', out, '--json'));
  assert.match(report.findings[0].detail, /wire name/);
  assert.equal(report.replay[1].problem, 'request changed');
});

test('optional JSON can be omitted, and adding a body or changing the method requires review', (t) => {
  const { gen, fixture, out, invoke } = setup(t);
  const spec = fixture((doc) => {
    const body = doc.paths['/stock/{sku}'].post.requestBody;
    body.required = false;
    body.content = { 'application/merge-patch+json': body.content['application/json'] };
  });
  gen(spec);
  const args = ['adjust-stock', '--sku=A001', '--x-tenant-id=T01'];
  const empty = JSON.parse(invoke(0, ...args)).request;
  assert.equal(empty.body, undefined);
  assert.equal(empty.headers['Content-Type'], undefined);
  const withBody = JSON.parse(invoke(0, ...args, '--body={"delta":-5}')).request;
  assert.deepEqual(withBody.body, { delta: -5 });
  assert.equal(withBody.headers['Content-Type'], 'application/merge-patch+json');
  const updated = fixture((doc) => {
    const item = doc.paths['/stock/{sku}'];
    item.put = item.post;
    delete item.post;
  });
  const result = JSON.parse(tf(2, 'check', updated, '-o', out, '--json'));
  assert.ok(result.findings.some((f) => f.detail === 'method changed from POST to PUT'));
  assert.ok(result.findings.some((f) => f.detail === 'JSON request body changed'));
  assert.deepEqual(result.replay.find((row) => row.operation === 'adjust-stock').fix.cli, [
    '--body=<json>',
  ]);
});

test('unsupported body encoding and cyclic JSON references fail without emitting a bundle', (t) => {
  const { fixture, out } = setup(t);
  for (const [content, message] of [
    [{ 'multipart/form-data': { schema: { type: 'object' } } }, /Only JSON/],
    [{ 'application/json': { schema: { $ref: '#/components/schemas/Loop' } } }, /recursive/],
  ]) {
    const source = fixture((doc) => {
      doc.paths['/stock/{sku}'].post.requestBody.content = content;
      doc.components = {
        schemas: {
          Loop: { type: 'object', properties: { child: { $ref: '#/components/schemas/Loop' } } },
        },
      };
    });
    assert.match(tf(1, 'generate', source, '-o', out), message);
    assert.equal(existsSync(out), false);
  }
});
