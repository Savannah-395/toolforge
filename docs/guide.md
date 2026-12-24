# ToolForge guide

[Home](../README.md) · [中文指南](guide.zh-CN.md) · [Client setup](clients.md) · [Docker](../README.md#docker)

## ToolForge Studio

**Open `dist/studio.html` in the prebuilt archive.** The workspace switches between English and Simplified Chinese and runs offline in the browser. It imports OpenAPI 3.0 / 3.1, Swagger 2.0 and cURL commands and generates the same portable bundles as the CLI. Running exported tools requires Node.js 22+.

![ToolForge Studio workspace](studio.png)

[Light theme](studio-light.png) · [Mobile](studio-mobile.png)

Select operations, inspect tool schemas, preview HTTP parameters, edit Skill rules and download a ZIP. Compare a candidate spec with the selected operations before saving a new project. Previews run locally. Sending a request contacts the API you specify. To verify a downloaded ZIP, unpack it into an empty directory and run `node dist/toolforge.cjs test -o /path/to/unpacked` from the ToolForge checkout.

Studio saves project specs and rules in browser local storage when available. Use sanitized specifications. You can turn off persistence in project settings. Browser profiles, ports and local file paths may have separate stores. Keep your original spec and export any work you need to retain.

From source, run `npm ci --ignore-scripts`, then `npm run build`. Open the HTML file or run `npm run studio` and visit [the local workspace](http://127.0.0.1:4173/). The server listens on loopback and includes a temporary inventory API. Use `npm run studio -- --port 4180` for a different port.

## Import an API and control access

```sh
node dist/toolforge.cjs generate examples/stock.curl -o curl-tools
node dist/toolforge.cjs generate examples/stock-31.yaml -o openapi-tools
node dist/toolforge.cjs generate examples/stock-swagger.yaml -o swagger-tools
node dist/toolforge.cjs generate examples/inventory-crud.yaml --policy examples/policy.json -o restricted
node dist/toolforge.cjs test -o restricted
```

In Studio, open **Import API** and select **cURL**. Paste a single command or choose **Use example**. The parser reads text without executing it. Use `generate -` to read from stdin. See the [sample command](../examples/stock.curl). Supported syntax includes POSIX-style quotes, line continuation, `-X`, `-H`, `-d`, `--data-raw`, `--url` and `--json`. File references, pipelines, multiple URLs and non-JSON bodies are rejected.

Review the literal URL path before importing. IDs in the path are retained. Query parameters, ordinary headers and JSON fields are inferred as required inputs. Studio temporarily prefills the debugger with sample values. The original command, host and argument values are excluded from stored projects and generated bundles. Cookies are discarded. Re-enter Bearer and header API key credentials before sending.

![ToolForge Studio permission matrix](permissions.png)

Open **Permissions** to choose the operations to include, toggle MCP, CLI and Skill access independently and set execution policy. Blocked operations are hidden from the corresponding entry point and direct calls are refused. The copied Skill has a separate, filtered schema and examples. Rebuild and redistribute your tools after editing a policy.

| Mode | Behavior |
| --- | --- |
| `allow` | GET only. This is the GET default. Generated tools still need `--live`. |
| `confirm` | Default for POST, PUT and PATCH. Each live call requires explicit confirmation. GET can use this too. |
| `preview` | Default for DELETE. Live calls are blocked even with confirmation. |
| `deny` | Disable the operation across all generated targets and project debugging. |

Use **Export policy** and **Import policy** to transfer a policy. The [policy file](../examples/policy.json) maps normalized IDs to `mcp`, `cli` and `skill` booleans and a `mode`. When supplying a file, omitted operations are denied. The CLI preserves existing permissions on regeneration. New or rerouted writes trigger review during `check` and stop regeneration before changing the bundle. After review, append `--approve-writes adjust-stock` to your generation command, using comma-separated IDs for multiple routes. With a restricted policy also grant the new operation in your policy file. In Studio review these routes under **Permissions → Review**.

The project inspector follows the execution mode. Manual requests are independent. These controls govern generated entry points. Enforce authorization on your API too. A local operator who has the keys can change local files.

## Debug an API

![Previewing a POST request](request.png)

Start `node dist/toolforge.cjs studio` or double-click `Studio.command` on macOS. In the sample project, open **Request lab**. With **Local demo API** selected, send `POST /stock/A001` with `{"delta":5}`. Inventory changes from 245 to 250. PUT and PATCH accept `{"quantity":150}`. Set DELETE to **Confirm** in **Permissions** first. DELETE returns 204 and subsequent GET returns 404. Restart the server to reset the data.

Use **Project API** for imported operations or **Manual** to enter a method, base URL, route, headers and JSON body. Select **Direct** for direct connections. The standalone HTML supports direct mode only. Direct calls require the API to allow the browser origin, methods and headers via CORS. To reach a trusted API without CORS, start a local relay bound to its base URL and select **Local relay**.

```sh
node dist/toolforge.cjs studio --upstream https://api.example.com/v1
```

**Preview** prepares the request. **Send request** sends GET immediately under the default GET policy and asks for confirmation before every write or deletion. Inspect HTTP status, elapsed time, response size, headers and payload, including error bodies. Canceling or losing a response can leave a completed write on the server. Check the result before retrying. Debug credentials and responses stay out of stored projects and exports. Ordinary parameters and response data may be visible.

## What an upgrade check catches

A warehouse team makes a single change to an API. The warehouse parameter, previously optional, becomes required. An old example still looks plausible, but your agent can no longer use it. ToolForge shows which call broke before you replace the generated tools.

```text
API 1.0.0 → 2.0.0
  BREAKING  get-stock  --warehouse is now required
  FAIL  get-stock  examples.json#2  Missing required argument warehouse
        CLI    supply --warehouse=<string>
        MCP    supply warehouse (string)
        Skill  review skills/erp/references/commands.md#get-stock
```

## Try the inventory demo

In the prebuilt archive, run `node dist/toolforge.cjs demo`. From a source checkout, build first.

```sh
npm ci --ignore-scripts
npm run build
npm run demo
```

The demo runs locally with synthetic data. It generates two GET tools and a POST tool, checks four example calls via each interface and intentionally catches the v2 break. A final `Demo passed` means the break was detected and the v1 files remain intact. No model, account, API key or remote service is required.

## Generate and test

```sh
node dist/toolforge.cjs generate examples/erp-v1.json --name erp -o generated
node generated/cli.cjs --help
node generated/cli.cjs get-stock --sku A001 --warehouse WH01 --x-tenant-id T01
node dist/toolforge.cjs test -o generated --cases examples/inventory-cases.json
```

```json
{
  "mode": "preview",
  "request": {
    "method": "GET",
    "path": "/stock/A001?warehouse=WH01",
    "headers": { "X-Tenant-Id": "T01" },
    "bearer": false
  }
}
```

Replace the input with a trusted local JSON or YAML spec. Use `--only get-stock,list-warehouses` to restrict the operation list. Operation IDs and parameter keys become kebab-case. ToolForge remembers the selection when regenerating in the same directory. Choose another directory to start fresh. Unknown selections and unsupported schemas on selected operations stop generation. HEAD, OPTIONS and TRACE are skipped.

| Artifact | How to use it |
| --- | --- |
| `generated/cli.cjs` | Run `node generated/cli.cjs get-stock --help` for accepted arguments. |
| `generated/mcp.cjs` | Use the client configuration below. This is a stdio process. |
| `generated/skills/erp/` | Copy the whole folder into your agent's skills directory. It includes the runtime and command examples. |
| `skills/erp/references/rules.md` inside the bundle | Edit your team's rules here. Regeneration preserves them. |
| `.toolforge.json` inside the bundle | Tracks generated files. If they change by hand, regeneration stops. Save your edits before generating in a fresh directory. |

### Connect an MCP client

Run `node generated/setup.cjs cursor` to print a configuration with absolute paths. See [all six clients](clients.md). The server defaults to preview. The tool name is `get-stock` and the arguments are `{"sku":"A001","warehouse":"WH01","x-tenant-id":"T01"}`.

```json
{
  "mcpServers": {
    "erp": {
      "command": "node",
      "args": ["/absolute/path/to/generated/mcp.cjs"]
    }
  }
}
```

### Contact a real service

Review the spec, the selected operations and the destination first. A GET route can still have side effects. Set `TOOLFORGE_BASE_URL` to a trusted HTTPS API root including any base path. The generator ignores top-level `servers` URLs. For an operation declaring HTTP bearer authentication, supply `TOOLFORGE_TOKEN` through the process environment. For a header API key, use `TOOLFORGE_API_KEY`. Keep credentials out of examples, parameters and source control. Previews expose ordinary parameter values.

Try all five methods against the [sample spec](../examples/inventory-crud.yaml). The first call previews a POST. The second writes to the in-memory demo API while Studio is running on port 4173.

```sh
node dist/toolforge.cjs generate examples/inventory-crud.yaml --name stock -o stock-tools
node stock-tools/cli.cjs adjust-stock --sku A001 --x-tenant-id T01 --body '{"delta":5}'
export TOOLFORGE_BASE_URL=http://127.0.0.1:4173/__demo
node stock-tools/cli.cjs adjust-stock --sku A001 --x-tenant-id T01 --body '{"delta":5}' --live --confirm
```

CLI and Skill scripts require `--live` for a GET and `--live --confirm` for each mutation. MCP started with `--live` alone allows GET only. Writes require both `--live --allow-writes` at startup and `"confirm":true` in each tool call. The client supplies this flag and must obtain approval first. Restrict exported operations and use a scoped account. Redirects are rejected. Plain HTTP is restricted to loopback. Real calls have a 15-second timeout, a 1 MiB JSON payload limit and a 2 MiB response limit.

## Check an upgrade

```sh
node dist/toolforge.cjs check examples/erp-v2.json -o generated --cases examples/inventory-cases.json
```

The command above exits **2** for the example change. It compares operation definitions and replays structured inputs through the proposed request builder in memory. It never executes Markdown or mutates the bundle. It can flag changed operations, paths, parameter locations, requiredness, types, bounds, enums, HTTP methods, JSON request schemas and authentication requirements. It does not evaluate response compatibility or interpret prose.

Add cases in the [example format](../examples/inventory-cases.json) with an operation name, typed input and optional expected request. Independent expected requests catch mistakes common to both entry points. Treat case files as test data and use synthetic values.

Once the caller can supply the warehouse, review your local rules and regenerate.

```sh
node dist/toolforge.cjs generate examples/erp-v2.json -o generated
node dist/toolforge.cjs test -o generated --cases examples/inventory-cases.json
node generated/cli.cjs get-stock --sku A001 --warehouse WH01 --x-tenant-id T01
```

The generate, check, test and demo commands accept `--json`. Exit 0 means success, 1 indicates a generation, input or test error, and 2 means an upgrade needs review. The demo treats its expected incompatibility as success.

## Supported inputs and limits

- [OpenAPI 3.1](../examples/stock-31.yaml) supports nullable JSON body types, two-branch unions with null, scalar `const`, numeric exclusive bounds and optional nullable query parameters. Omit an optional parameter to leave it unset.
- [Swagger 2.0](../examples/stock-swagger.yaml) maps shared parameters, `definitions`, `in: body`, JSON `consumes` and header API keys. `basePath` is included in the generated route. Do not repeat it in the base URL. Host and scheme are never trusted automatically.
- OpenAPI 3.0.x / 3.1.x and Swagger 2.0 JSON/YAML up to 8 MiB. Local acyclic parameter and schema references, path-level parameters and operation overrides.
- GET, POST, PUT, PATCH and DELETE. Scalar string, integer, number and boolean inputs in path, query and headers. Basic enums, numeric bounds and length limits. Format annotations are not enforced.
- JSON and +json request bodies with nested objects, arrays, required fields and scalar constraints. Anonymous, HTTP bearer and a single header API key are supported. Remote references, general schema composition, forms, file uploads, cookies and OAuth flows are outside this subset.
- The generated Skill is an executable reference with a separate rule file. Business policy must come from people who understand the API. Migration hints never invent missing business inputs.

## Development

Run `npm test` for type checking, build, offline tests and loopback HTTP tests. `npm run test:offline` skips the listening socket. `npm run format:check` checks Prettier formatting. The [optional CI template](../automation/ci.yml) targets Node 22 and 24.

Run `npm run test:studio` for browser-based direct requests, relay tests and the ZIP round trip. This uses an installed Google Chrome by default. Set `CHROME_PATH` to a Chromium executable to override it.

The [compiler](../src/compiler.ts) produces a small typed contract. [One request builder](../src/model.ts) drives [both entry points](../src/runtime.ts). The [generator](../src/generate.ts) tracks managed files and keeps the Skill portable. [Verification](../src/verify.ts) launches the CLI, Skill script and an SDK client over stdio. The [upgrade checker](../src/check.ts) compares the old bundle with a candidate specification.

Generated bundles include dependency notices in the Skill's scripts folder.
