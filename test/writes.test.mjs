import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parse } from 'yaml';

const exec = promisify(execFile);
test('Generated CLI, Skill and MCP gate live writes and preserve method, API key and nested body', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tf-write-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const seen = [];
  const api = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({
      method: req.method,
      path: req.url,
      tenant: req.headers['x-tenant-id'],
      key: req.headers['x-work-key'],
      type: req.headers['content-type'],
      body: raw ? JSON.parse(raw) : undefined,
    });
    if (req.method === 'DELETE') return res.writeHead(204).end();
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => api.close());
  const env = {
    TOOLFORGE_BASE_URL: 'http://127.0.0.1:' + api.address().port + '/v1/',
    TOOLFORGE_API_KEY: 'example-only',
  };
  const doc = parse(readFileSync('examples/inventory-crud.yaml', 'utf8'));
  doc.components.securitySchemes = { key: { type: 'apiKey', in: 'header', name: 'X-Work-Key' } };
  doc.security = [{ key: [] }];
  const source = join(dir, 'spec.json');
  const policy = join(dir, 'rules.json');
  writeFileSync(
    policy,
    JSON.stringify({
      'get-stock': {},
      'set-stock': {},
      'adjust-stock': {},
      'update-stock': {},
      'delete-stock': { mode: 'confirm' },
    }),
  );
  writeFileSync(source, JSON.stringify(doc));
  await exec(process.execPath, [
    'dist/toolforge.cjs',
    'generate',
    '--policy',
    policy,
    source,
    '-o',
    dir,
    '-n',
    'erp',
  ]);
  const run = (bin, ...args) => exec(process.execPath, [join(dir, bin), ...args], { env });
  const flags = ['--sku=A/001', '--x-tenant-id=T01'];
  const fields = { sku: 'A/001', 'x-tenant-id': 'T01' };
  const missing = run('cli.cjs', 'delete-stock', ...flags, '--live');
  await assert.rejects(missing, /--confirm/);
  for (const [raw, error] of [
    ['{', /Invalid JSON/],
    ['{"delta":3,"audit":[{}]}', /missing required field reason/],
    ['{"delta":true}', /expected integer/],
    ['{"delta":1,"extra":1}', /unexpected field/],
  ]) {
    await assert.rejects(
      run('cli.cjs', 'adjust-stock', ...flags, '--live', '--confirm', '--body=' + raw),
      error,
    );
  }
  const connect = async (...args) => {
    const c = new Client({ name: 'qa', version: '1.0.0' });
    t.after(() => c.close());
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(dir, 'mcp.cjs'), '--live', ...args],
        env,
      }),
    );
    return c;
  };
  const readOnly = await connect();
  assert.equal(
    (await readOnly.callTool({ name: 'delete-stock', arguments: { ...fields, confirm: true } }))
      .isError,
    true,
  );
  const client = await connect('--allow-writes');
  const tools = (await client.listTools()).tools;
  const adjust = tools.find((t) => t.name === 'adjust-stock');
  assert.equal(adjust.annotations.destructiveHint, true);
  assert.equal(
    adjust.inputSchema.properties.body.properties.audit.items.properties.reason.type,
    'string',
  );
  assert.ok(adjust.inputSchema.required.includes('confirm'));
  assert.equal((await client.callTool({ name: 'delete-stock', arguments: fields })).isError, true);
  assert.equal(seen.length, 0);
  for (const [name, method, body] of [
    ['adjust-stock', 'POST', { delta: -5, audit: [{ reason: '已出库' }] }],
    ['set-stock', 'PUT', { quantity: 0 }],
    ['update-stock', 'PATCH', { quantity: 9 }],
    ['delete-stock', 'DELETE'],
  ]) {
    const args = [name, ...flags, ...(body ? ['--body=' + JSON.stringify(body)] : [])];
    const preview = (await run('cli.cjs', ...args)).stdout;
    assert.doesNotMatch(preview, /example-only/);
    assert.equal(JSON.parse(preview).request.method, method);
    const expected = { mode: 'live', status: body ? 200 : 204, data: body ? { ok: true } : '' };
    for (const bin of ['cli.cjs', 'skills/erp/scripts/cli.cjs']) {
      assert.deepEqual(
        JSON.parse((await run(bin, ...args, '--live', '--confirm')).stdout),
        expected,
      );
    }
    const reply = await client.callTool({ name, arguments: { ...fields, body, confirm: true } });
    assert.deepEqual(JSON.parse(reply.content[0].text), expected);
    assert.deepEqual(
      seen.splice(0),
      Array(3).fill({
        method,
        path: '/v1/stock/A%2F001',
        tenant: 'T01',
        key: 'example-only',
        type: body ? 'application/json' : undefined,
        body,
      }),
    );
  }
});
