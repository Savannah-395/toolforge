import { version as toolforgeVersion } from '../package.json';
import { enabled, scoped } from './policy.js';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { load, assertRunnable } from './generate.js';
import { userExamples } from './check.js';
import { argvFor, preview, checkName } from './model.js';
import { describe } from './runtime.js';

export async function verify(dir: string, cases?: string) {
  const { p, rows, contract } = load(dir);
  assertRunnable(dir, contract);
  const suite = [...rows, ...userExamples(cases)];
  const client = new Client({ name: 'toolforge-test', version: toolforgeVersion });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(dir, 'mcp.cjs')],
    env: {},
    stderr: 'inherit',
  });
  const results = [];
  try {
    await client.connect(transport, { timeout: 10000 });
    const { tools } = await client.listTools();
    const expectedTools = JSON.parse(
      JSON.stringify(scoped(contract, 'mcp').operations.map((op) => describe(op))),
    );
    if (
      tools.length !== expectedTools.length ||
      tools.some(
        (tool, i) =>
          tool.name !== expectedTools[i].name ||
          !isDeepStrictEqual(tool.inputSchema, expectedTools[i].inputSchema),
      )
    ) {
      throw new Error('MCP tool list or parameter schema differs from the contract');
    }
    for (const row of suite) {
      const { operation, input } = row;
      try {
        const op = contract.operations.find((o) => o.id === operation);
        if (!op) throw new Error('Unknown operation');
        checkName(op.id);
        for (const param of op.params) checkName(param.key);
        const request = preview(op, input);
        const expected = { mode: 'preview', request: row.expected ?? request };
        for (const name of ['cli.cjs', p.skillCli]) {
          if (!enabled(op, name === 'cli.cjs' ? 'cli' : 'skill')) {
            const probe = spawnSync(process.execPath, [resolve(dir, name), op.id, '--help'], {
              timeout: 10000,
              encoding: 'utf8',
              env: {},
            });
            if (probe.status !== 1 || !probe.stderr.includes('Unknown operation'))
              throw new Error(name + ' should deny this operation');
            continue;
          }
          const out = execFileSync(process.execPath, [resolve(dir, name), ...argvFor(row)], {
            timeout: 10000,
            encoding: 'utf8',
            env: {},
            stdio: ['ignore', 'pipe', 'pipe'],
          });
          if (!isDeepStrictEqual(JSON.parse(out), expected))
            throw new Error(name + ' request differs from expected');
        }
        if (!enabled(op, 'mcp')) {
          const denied = await client.callTool({ name: operation, arguments: input });
          if (!denied.isError) throw new Error('MCP should deny this operation');
        } else {
          const response = await client.callTool({ name: operation, arguments: input });
          const first = Array.isArray(response.content) && response.content[0];
          if (
            response.isError ||
            first?.type !== 'text' ||
            !isDeepStrictEqual(JSON.parse(first.text), expected)
          ) {
            throw new Error('MCP request differs from expected');
          }
        }
        results.push({
          operation,
          ok: true,
          verified: (['cli', 'skill', 'mcp'] as const).filter((k) => enabled(op, k)),
        });
      } catch (e) {
        results.push({ operation, ok: false, problem: (e as Error).message });
      }
    }
    return { ok: results.length > 0 && results.every((r) => r.ok), tools: tools.length, results };
  } finally {
    await client.close();
  }
}
