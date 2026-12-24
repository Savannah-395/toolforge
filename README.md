![ToolForge turns one API into an MCP server, a CLI and an Agent Skill](docs/banner.svg)

# ToolForge

Build **an MCP server, a CLI and an Agent Skill** from the same OpenAPI, Swagger or cURL input. Preview the HTTP request each tool would send. When the API changes, replay old calls before you regenerate.

[Website](https://savannah-395.github.io/toolforge/) · [Open Studio](https://savannah-395.github.io/toolforge/studio.html?lang=en) · [Watch the demo](https://savannah-395.github.io/toolforge/#demo) · [Download v1.0](https://github.com/Savannah-395/toolforge/releases/tag/v1.0.0)

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Client setup](docs/clients.md) · [Guide](docs/guide.md) · [v1.0.0](CHANGELOG.md) · [Apache-2.0](LICENSE)

![In Studio, six inventory endpoints are selected and the get-stock MCP schema is open](docs/studio.png)

[Light theme](docs/studio-light.png) · [Mobile](docs/studio-mobile.png) · [Permissions](docs/permissions.png) · [Request lab](docs/request.png)

## Quick start

**Try it in your browser** in [Studio](https://savannah-395.github.io/toolforge/studio.html?lang=en). Use the sample project or a sanitized specification. The hosted editor defaults to session-only storage.

**Run locally** with Node.js 22+ for the inventory API. This command installs the versioned archive from GitHub Releases into the npx cache.

```sh
npx --yes https://github.com/Savannah-395/toolforge/releases/download/v1.0.0/toolforge-local-1.0.0.tgz studio
```

**From a checkout**, run these commands at the repository root.

```sh
npm ci --ignore-scripts
npm run build
npm run studio
```

Open [Studio on localhost](http://127.0.0.1:4173/). The sample project includes a temporary inventory API. Pick **Request lab → POST /stock/{sku} → Local demo API**. Send `{"delta":5}` for `A001` and confirm once. The stock count goes from 245 to 250. Restart Studio to reset the demo.

**With the packaged files**, run one command in the folder containing the `.tgz`. This uses the local archive and works with an empty npm cache.

```sh
npx --yes --offline ./toolforge-local-1.0.0.tgz studio
```

Use `--no-open` to skip browser launch or `--port 4180` to change ports. For fully offline editing, open `ToolForge-Studio.html` directly. Running exported tools requires Node.js 22+.

### Docker

```sh
docker compose up --build
```

The [Compose service](compose.yaml) publishes port 4173 on `127.0.0.1`. Override the host port with `TOOLFORGE_PORT=4180 docker compose up --build`. Check `/healthz` and stop with `docker compose down`. Studio is a single-user local tool. Keep it off public networks. Projects stay in the browser and the inventory demo lives in memory.

## Connect an agent

Select endpoints, set **Permissions** and choose **Build bundle**. Extract the ZIP and open **Connect a client** to copy or download a configuration. Or generate a sample from the repository and print the settings for your machine.

```sh
node dist/toolforge.cjs generate examples/erp-v1.json --name erp -o generated
node dist/toolforge.cjs test -o generated
node generated/setup.cjs codex
```

![Studio showing the command and TOML for a local Codex server](docs/clients.png)

[Codex, Claude Desktop, Claude Code, Cursor, VS Code and OpenClaw](docs/clients.md) have separate presets. Each starts in preview mode. Merge the generated entry into your client settings and reload the client. No tokens are embedded.

| Output | Try it in the sample bundle |
| --- | --- |
| CLI | `node generated/cli.cjs get-stock --sku A001 --x-tenant-id T01` |
| MCP | Ask the client to preview `get-stock` with `{"sku":"A001","x-tenant-id":"T01"}`. |
| Agent Skill | Install the complete `generated/skills/erp/` directory. Edit `references/rules.md` inside it to add your own business rules. |

## Catch a breaking change

The [v2 inventory spec](examples/erp-v2.json) makes `warehouse` mandatory. Test it against the bundle you just built.

```sh
node dist/toolforge.cjs check examples/erp-v2.json -o generated --cases examples/inventory-cases.json
```

```text
BREAKING  get-stock  --warehouse is now required
FAIL  get-stock  examples.json#2  Missing required argument warehouse
      CLI    supply --warehouse=<string>
      MCP    supply warehouse (string)
      Skill  review skills/erp/references/commands.md#get-stock
```

Exit code **2** flags the incompatible request. Your existing bundle stays intact. Run `npm run demo` to see generation, verification and this expected failure in one command.

## Scope and safety

- Import [OpenAPI 3.0](examples/inventory-crud.yaml), [OpenAPI 3.1](examples/stock-31.yaml), [Swagger 2.0](examples/stock-swagger.yaml) or a [single cURL command](examples/stock.curl). The parser reads cURL as text. See [supported inputs and limits](docs/guide.md#supported-inputs-and-limits).
- Preview GET, POST, PUT, PATCH and DELETE locally. **Send request** contacts the selected service. Review the target and credentials first.
- Use [policies](examples/policy.json) to control each endpoint and output separately. Live writes need confirmation. DELETE starts in preview mode. Your API must enforce its own permissions.

[Development](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Full guide](docs/guide.md)
