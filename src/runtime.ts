import { version as toolforgeVersion } from '../package.json';
import { access, scoped } from './policy.js';
import { exchange } from './http.js';
import { describe } from './tool.js';
export { setup } from './setup.js';
export { describe } from './tool.js';
import { parseArgs } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { fromFlag, preview, type Contract, type Operation, type Preview } from './model.js';

function findOperation(c: Contract, id: string) {
  const op = c.operations.find((op) => op.id === id);
  if (!op) throw new Error(`Unknown operation ${id}`);
  return op;
}

async function send(req: Preview) {
  const base = process.env.TOOLFORGE_BASE_URL;
  if (!base) throw new Error('Set TOOLFORGE_BASE_URL to a trusted API endpoint for --live');
  if (req.bearer) {
    const token = process.env.TOOLFORGE_TOKEN;
    if (!token) throw new Error('Set TOOLFORGE_TOKEN for this operation');
    req.headers.Authorization = 'Bearer ' + token;
  }
  if (req.apiKey) {
    const key = process.env.TOOLFORGE_API_KEY;
    if (!key) throw new Error('Set TOOLFORGE_API_KEY for this operation');
    req.headers[req.apiKey] = key;
  }
  const response = await exchange(base, req);
  if (response.status < 200 || response.status >= 300)
    throw new Error('API returned HTTP ' + response.status);
  const data =
    response.text && /json/i.test(response.headers['content-type'] ?? '')
      ? JSON.parse(response.text)
      : response.text;
  return { mode: 'live', status: response.status, data };
}

async function run(op: Operation, args: Record<string, unknown>, live: boolean, confirmed = false) {
  const req = preview(op, args);
  if (live && ['deny', 'preview'].includes(access(op).mode))
    throw new Error('Policy permits preview only');
  if (live && access(op).mode === 'confirm' && !confirmed)
    throw new Error('Explicit confirmation required. CLI: add --confirm. MCP: supply confirm=true');
  return live ? send(req) : { mode: 'preview', request: req };
}

export function cli(c: Contract, args: string[]) {
  return invoke(scoped(c, 'cli'), args);
}
export function skill(c: Contract, args: string[]) {
  return invoke(scoped(c, 'skill'), args);
}
async function invoke(contract: Contract, args: string[]) {
  const [id, ...tail] = args;
  if (!id || id === '--help' || id === '-h') {
    console.log(
      [
        `${contract.name} · preview by default · add --live to send`,
        ...contract.operations.map(
          (op) => `  ${op.id}    ${op.method} ${op.path}  [${access(op).mode}]`,
        ),
        'Run <operation> --help for parameters.',
      ].join('\n'),
    );
    return;
  }
  const op = findOperation(contract, id);
  if (tail.includes('--help') || tail.includes('-h')) {
    console.log(
      [
        `${op.id}    ${op.method} ${op.path}`,
        ...op.params.map(
          (p) =>
            `  --${p.key} <${p.type}>    ${p.location} ${p.name} (${p.required ? 'required' : 'optional'})`,
        ),
        ...(op.body
          ? ['  --body <json>   ' + op.body.media + (op.body.required ? ' (required)' : '')]
          : []),
        '  --live    Contact TOOLFORGE_BASE_URL',
        ...(access(op).mode === 'confirm'
          ? ['  --confirm    Approve this call']
          : access(op).mode === 'preview'
            ? ['  Policy permits preview only']
            : []),
      ].join('\n'),
    );
    return;
  }
  const options = Object.fromEntries(op.params.map((p) => [p.key, { type: 'string' as const }]));
  const { values, tokens } = parseArgs({
    args: tail,
    strict: true,
    tokens: true,
    options: {
      ...options,
      ...(op.body ? { body: { type: 'string' as const } } : {}),
      live: { type: 'boolean' },
      confirm: { type: 'boolean' },
    },
  });
  const keys = tokens.filter((t) => t.kind === 'option').map((t) => t.name);
  if (new Set(keys).size !== keys.length) throw new Error('Duplicate flag');
  const input: Record<string, unknown> = {};
  for (const p of op.params) {
    if (Object.hasOwn(values, p.key))
      input[p.key] = fromFlag(p, (values as Record<string, string>)[p.key]);
  }
  if (typeof values.body === 'string') {
    try {
      input.body = JSON.parse(values.body);
    } catch {
      throw new Error('Invalid JSON in --body');
    }
  }

  console.log(
    JSON.stringify(await run(op, input, values.live === true, values.confirm === true), null, 2),
  );
}

export async function serve(all: Contract, args: string[]) {
  const contract = scoped(all, 'mcp');
  const { values } = parseArgs({
    args,
    options: { live: { type: 'boolean' }, 'allow-writes': { type: 'boolean' } },
  });
  const live = values.live === true;
  const allowWrites = values['allow-writes'] === true;
  const server = new Server(
    { name: contract.name, version: toolforgeVersion },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: contract.operations.map((op) => describe(op, live, allowWrites)),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      const op = findOperation(contract, params.name);
      if (live && op.method !== 'GET' && !allowWrites)
        throw new Error('Start the MCP server with --live --allow-writes to enable mutations');
      const input = { ...params.arguments };
      const confirmed = live && access(op).mode === 'confirm' && input.confirm === true;
      if (confirmed) delete input.confirm;
      const result = await run(op, input, live, confirmed);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: (e as Error).message }] };
    }
  });
  await server.connect(new StdioServerTransport());
}
