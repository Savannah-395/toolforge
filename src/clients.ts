import { checkName, type Contract } from './model.js';
import { scoped } from './policy.js';

export const clients = {
  codex: {
    name: 'Codex',
    path: '~/.codex/config.toml',
    group: 'mcp_servers',
    doc: 'https://developers.openai.com/codex/mcp/',
  },
  'claude-desktop': {
    name: 'Claude Desktop',
    path: 'claude_desktop_config.json',
    group: 'mcpServers',
    doc: 'https://modelcontextprotocol.io/docs/develop/connect-local-servers',
  },
  'claude-code': {
    name: 'Claude Code',
    path: '.mcp.json',
    group: 'mcpServers',
    doc: 'https://code.claude.com/docs/en/mcp',
  },
  cursor: {
    name: 'Cursor',
    path: '.cursor/mcp.json',
    group: 'mcpServers',
    doc: 'https://cursor.com/docs/context/mcp',
  },
  vscode: {
    name: 'VS Code',
    path: '.vscode/mcp.json',
    group: 'servers',
    doc: 'https://code.visualstudio.com/docs/copilot/reference/mcp-configuration',
  },
  openclaw: {
    name: 'OpenClaw',
    path: '~/.openclaw/openclaw.json',
    group: 'mcp.servers',
    doc: 'https://docs.openclaw.ai/cli/mcp',
  },
} as const;
export type ClientId = keyof typeof clients;
export const clientIds = Object.keys(clients) as ClientId[];

function absolute(value: string) {
  return (
    /^(?:\/|[a-z]:[\\/])/i.test(value) && !/[\x00-\x1f\x7f]/.test(value) && !value.includes('${')
  );
}

export function clientConfig(id: string, c: Contract, directory: string, node = 'node') {
  if (!Object.hasOwn(clients, id)) throw new Error('Choose a client from ' + clientIds.join(', '));
  if (!scoped(c, 'mcp').operations.length) throw new Error('No enabled MCP tools');
  const name = checkName(c.name);
  if (!absolute(directory) || /(?:^|[\\/])mcp\.cjs$/i.test(directory))
    throw new Error('Enter the absolute bundle directory, without mcp.cjs');
  if (node !== 'node' && !absolute(node))
    throw new Error('Use node or an absolute path to the Node executable');
  const sep = /^[a-z]:\\/i.test(directory) ? '\\' : '/';
  const file = directory.replace(/[\\/]+$/, '') + sep + 'mcp.cjs';
  const server = { command: node, args: [file] };
  if (id === 'codex')
    return `[mcp_servers.${name}]\ncommand = ${JSON.stringify(node)}\nargs = [${JSON.stringify(file)}]\n`;
  const entry = id === 'vscode' || id === 'claude-code' ? { type: 'stdio', ...server } : server;
  const servers = { [name]: entry };
  return (
    JSON.stringify(
      id === 'openclaw'
        ? { mcp: { servers } }
        : id === 'vscode'
          ? { servers }
          : { mcpServers: servers },
      null,
      2,
    ) + '\n'
  );
}
