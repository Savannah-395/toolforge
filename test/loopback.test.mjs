import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const exec = promisify(execFile);

test('live CLI, copied Skill and MCP reach the same loopback endpoint with the same headers', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'toolforge-net-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({
      method: req.method,
      path: req.url,
      tenant: req.headers['x-tenant-id'],
      auth: req.headers.authorization,
    });
    if (req.url.includes('redirect')) {
      res.writeHead(302, { Location: '/other' });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ stock: 245 }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const env = {
    TOOLFORGE_BASE_URL: `http://127.0.0.1:${server.address().port}/api/`,
    TOOLFORGE_TOKEN: 'test-only',
  };
  const spec = JSON.parse(readFileSync('examples/erp-v1.json'));
  spec.components = { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } };
  spec.security = [{ token: [] }];
  const source = join(dir, 'api.json');
  writeFileSync(source, JSON.stringify(spec));
  await exec(process.execPath, ['dist/toolforge.cjs', 'generate', source, '-o', dir, '-n', 'erp']);
  const args = [
    'get-stock',
    '--sku',
    'A/001',
    '--x-tenant-id',
    'T01',
    '--warehouse',
    'East & West',
  ];
  for (const bin of ['cli.cjs', 'skills/erp/scripts/cli.cjs']) {
    const { stdout } = await exec(process.execPath, [join(dir, bin), ...args, '--live'], { env });
    assert.deepEqual(JSON.parse(stdout), { mode: 'live', status: 200, data: { stock: 245 } });
  }
  const client = new Client({ name: 'toolforge-integration', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(dir, 'mcp.cjs'), '--live'],
      env,
    }),
  );
  const call = (input) => client.callTool({ name: 'get-stock', arguments: input });
  const invalid = await call({ sku: 'A001' });
  assert.equal(invalid.isError, true);
  const result = await call({ sku: 'A/001', 'x-tenant-id': 'T01', warehouse: 'East & West' });
  assert.deepEqual(JSON.parse(result.content[0].text), {
    mode: 'live',
    status: 200,
    data: { stock: 245 },
  });
  assert.deepEqual(
    seen,
    Array(3).fill({
      method: 'GET',
      path: '/api/stock/A%2F001?warehouse=East+%26+West',
      tenant: 'T01',
      auth: 'Bearer test-only',
    }),
  );
  await assert.rejects(
    exec(process.execPath, [join(dir, 'cli.cjs'), ...args, '--live'], {
      env: { ...env, TOOLFORGE_TOKEN: '' },
    }),
    /TOOLFORGE_TOKEN/,
  );
  assert.equal(seen.length, 3);
  const redirect = await call({ sku: 'redirect', 'x-tenant-id': 'T01' });
  assert.equal(redirect.isError, true);
  assert.equal(seen.length, 4);
});
