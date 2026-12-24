# Connect an agent

[Home](../README.md) · [中文配置说明](../README.zh-CN.md#接入-agent)

## Generate a local MCP configuration

1. Enable MCP for at least one selected endpoint in **Permissions**. Rebuild your bundle after changing access.
2. Extract it to a permanent location on the computer that runs the client. Use Node.js 22 or later.
3. In that folder, choose one client ID from the table and run `node setup.cjs codex` with that ID. The command prints a complete example with the local Node executable and server paths. You can run it from another directory by passing the path to `setup.cjs`.
4. Review the paths. Merge only the named server into the matching group in your client settings. Keep any other servers and avoid duplicate keys. Reload the client and check the tools list.

| Client and documentation | ID | Settings | Group |
| --- | --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `codex` | `~/.codex/config.toml` | `mcp_servers` |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | `claude-desktop` | Developer settings → Edit Config | `mcpServers` |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `claude-code` | Project `.mcp.json` | `mcpServers` |
| [Cursor](https://cursor.com/docs/context/mcp) | `cursor` | Project `.cursor/mcp.json` | `mcpServers` |
| [VS Code](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration) | `vscode` | Project `.vscode/mcp.json` | `servers` |
| [OpenClaw](https://docs.openclaw.ai/cli/mcp) | `openclaw` | `~/.openclaw/openclaw.json` | `mcp.servers` |

Studio also offers **Connect a client**. Select the operating system, enter the absolute path to the extracted directory and optionally enter the Node executable path. Copy or download the generated configuration. If you run Studio in Docker, use paths on the client machine. Do not use paths inside the Studio container.

### Example with the demo bundle

From a built ToolForge checkout, the following two commands print equivalent TOML.

```sh
node dist/toolforge.cjs demo
node dist/toolforge.cjs client codex -o demo
node demo/setup.cjs codex
```

```toml
[mcp_servers.erp]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/demo/mcp.cjs"]
```

To save a separate file, run `node demo/setup.cjs vscode --write ./erp-vscode.json`. The command creates a new file and refuses to overwrite an existing one. Use `--node /absolute/path/to/node` to select a different executable. Moving the bundle requires regenerating the configuration.

Ask the agent to preview `get-stock` with `{"sku":"A001","x-tenant-id":"T01"}`. Expect `mode: preview` and a request for `/stock/A001`. The server runs over stdio. You can stop Studio once the bundle has been extracted.

## Install a Skill

Copy the entire `skills/erp` folder from the demo bundle. Include `scripts` and `references`. If you generated a different name, substitute it for `erp`. Keep your existing rules when updating an installed copy.

- [Codex](https://developers.openai.com/codex/skills/) reads project Skills in `.agents/skills/erp/`.
- [Claude Code](https://code.claude.com/docs/en/skills) reads project Skills in `.claude/skills/erp/`.

Verify the copy from its directory with `node scripts/cli.cjs --help`. Regenerate and reinstall it after a policy change.

## Troubleshooting

- **No enabled MCP tools** means the selected endpoints are disabled or excluded from MCP. Check Permissions and build again.
- **Executable not found** often means the desktop app has a different PATH. Use `setup.cjs` to get an absolute path or fill in **Node path** in Studio.
- **Unexpected local paths** can indicate an older bundle or a directory that was moved. Rebuild from a trusted source and print the settings again.
- **Only previews appear** is the default behavior. See [live execution requirements](guide.md#contact-a-real-service) before enabling access to a service. Keep secrets outside shared settings.
