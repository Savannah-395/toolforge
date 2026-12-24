# ToolForge 使用指南

[项目首页](../README.zh-CN.md) · [English guide](guide.md) · [客户端接入](clients.md)

## 在浏览器里使用 ToolForge Studio

**解压发行包，双击 `dist/studio.html`。** 浏览器就能完成导入、预览、对比和 ZIP 打包，无需启动服务。运行导出的 CLI、MCP 和 Skill 脚本仍需 Node.js 22 或更高版本。

![ToolForge Studio 深色构建工作台](studio-zh.png)

[查看浅色界面](studio-light.png) · [查看手机布局](studio-mobile.png)

1. **导入 API**　拖入 OpenAPI 3.0 / 3.1 或 Swagger 2.0 的 JSON / YAML 文件，也可以粘贴一条 cURL 命令。初次打开时已载入库存示例。单击流程图左侧的文件节点可以查看源文档。
2. **选择接口**　复选框决定哪些操作进入 ZIP，点击接口行切换右侧预览。在「接口目录」中查看跳过的操作。按 ⌘ K 或 Ctrl K 搜索。
3. **检查参数**　在「请求调试」填写参数和 JSON。「预览请求」只组装请求，「发送请求」会访问指定服务。
4. **维护规则**　在「Skill 规则」中写入自己的业务要求。通过「版本对比」导入新版规范，核对原有调用。将新版另存为项目会保留规则和可用的原勾选项。
5. **导出成品**　点击「生成工具包」并下载 ZIP。解压到空目录，运行 `node cli.cjs --help`。在本项目目录使用 `node dist/toolforge.cjs test -o /解压目录` 验证三个入口。

页面会尝试在当前浏览器的本地存储中保存规范和规则。请使用脱敏数据。可在「项目设置」关闭缓存。不同文件路径、浏览器或端口的存储可能互不相通。容量不足时请及时导出并保留原始规范，ZIP 包只包含工具产物与规则。

**从源码运行**　先执行 `npm ci --ignore-scripts` 和 `npm run build`，再打开 `dist/studio.html`。也可以运行 `npm run studio` 并在浏览器打开 [本机工作台](http://127.0.0.1:4173/)。服务只监听本机端口，按 Ctrl+C 停止。自定义端口可用 `npm run studio -- --port 4180`。

## 从 cURL、OpenAPI 3.1 或 Swagger 2.0 开始

点击「导入 API」→「cURL」→「填入示例」→「解析接口」。核对方法与地址后添加到工作区。打开「请求调试」即可看到本次导入的参数。「预览请求」不联网。切换到「生成工具包」后，三种工具都使用相同的参数定义。

![在 Studio 中导入 cURL](import-curl.png)

也可以用命令行生成，每条命令写入独立目录。

```sh
node dist/toolforge.cjs generate examples/stock.curl -o curl-tools
node dist/toolforge.cjs generate examples/stock-31.yaml -o openapi-tools
node dist/toolforge.cjs generate examples/stock-swagger.yaml -o swagger-tools
node dist/toolforge.cjs test -o curl-tools
```

- [cURL 示例](../examples/stock.curl) 支持单条命令、引号、反斜线续行、`-X`、`-H`、`-d`、`--data-raw`、`--json`、`--url` 及常用长选项。可用 `generate -` 从标准输入读取文本。导入时不会运行 shell，拒绝文件引用、管道和多条命令。JSON 以外的表单和文件上传暂不支持。
- cURL 路径按原样建模，路径中的编号会保留，请先脱敏。普通查询参数、请求头和 JSON 对象字段按样本推断为必填项。原始命令、域名和参数值不会写入项目缓存或工具包。Studio 仅在当前页面保留用于调试的样例值。刷新页面后需重新填写。Cookie 会丢弃，Bearer Token 和 API Key 仅保留鉴权方式，真实调用前需重新提供。
- [OpenAPI 3.1 示例](../examples/stock-31.yaml) 支持 JSON 请求体中的可空类型、单一类型与 null 的两分支组合、标量 `const`、数值开区间及本地引用。可选的可空查询参数可省略。复杂组合和递归引用暂不支持。
- [Swagger 2.0 示例](../examples/stock-swagger.yaml) 支持 `basePath`、共享参数、`in: body`、`definitions`、JSON `consumes` 和请求头 API Key。`basePath` 已经包含在生成的路径中，填写基础地址时不要重复添加。`host` 与 `schemes` 不会自动用于真实调用。

## 管理权限

![按接口设置工具入口和调用策略](permissions-zh.png)

在「权限管理」勾选要打包的接口，单独设置 MCP、CLI 和 Skill 的开关。关闭某个入口后，该入口不会列出这个接口，也会拒绝直接调用。独立 Skill 文件夹只包含允许使用的接口定义和示例。项目调试使用同一执行策略，手动请求独立运行。每次变更后请重新生成并替换已分发的工具包。

| 策略 | 效果 |
|---|---|
| `allow` 允许查询 | 仅限 GET，默认使用此策略。生成工具仍需显式开启 `--live`。 |
| `confirm` 每次确认 | POST、PUT、PATCH 的默认策略。CLI / Skill 需要 `--confirm`，MCP 需要 `confirm: true`。GET 也可选此项。 |
| `preview` 仅预览 | DELETE 默认采用此策略。即使传入确认标志也不能真实调用。 |
| `deny` 禁用 | 所有入口均拒绝调用，项目调试也会停用。 |

「导出策略」保存当前勾选接口的 JSON，「导入策略」先展示修改范围，确认后应用。CLI 通过 `--policy` 读取同一格式，键为标准化后的接口 ID。提供策略文件时，未列出的接口全部禁用。单个接口可设置 `mcp`、`cli`、`skill` 布尔开关和 `mode`。建议写全四个字段，详见[策略示例](../examples/policy.json)。

```sh
node dist/toolforge.cjs generate examples/inventory-crud.yaml --policy examples/policy.json -o restricted
node dist/toolforge.cjs test -o restricted
node restricted/cli.cjs --help
```

同目录重新生成会继承已有权限。新写接口或写接口的方法、路径发生变化时，`check` 返回 2，`generate` 会在写入前停止。审查通过后，可向原生成命令追加 `--approve-writes adjust-stock`，多个 ID 用逗号分隔。使用显式权限表的项目还需为新增接口配置策略。网页升级时，相关接口会进入「权限管理」的「待审核」列表，选择执行策略后加入工具包。

本地策略约束生成的调用入口。持有工具包和密钥的人可以修改本地文件，服务端仍需独立鉴权和授权。MCP 确认标志由客户端传入，客户端负责获得用户同意。

## 调试真实 API

![ToolForge Studio 调整库存后的 HTTP 响应](debug-live.png)

**先试本机库存服务**　解压发行包后运行 `node dist/toolforge.cjs studio`，或在 Mac 上双击 `Studio.command`，打开[本机工作台](http://127.0.0.1:4173/)。选择示例项目的「请求调试」，确认连接方式为「本地演示 API」。演示服务使用内存保存数据，重启后恢复。单独打开 HTML 时只提供浏览器直连。

| 方法 | 在 `/stock/A001` 上试用 | 预期结果 |
|---|---|---|
| GET | 查询初始库存 | 245 |
| POST | `{"delta":5}` | 250 |
| PUT | `{"quantity":150}` | 150 |
| PATCH | `{"quantity":101}` | 101 |
| DELETE | 在权限管理中改为「每次确认」，再删除记录 | 返回 204，再查返回 404 |

**接入你的服务**　可导入 OpenAPI 并选择「项目接口」，也可直接选「手动请求」。将基础地址（如 `https://api.example.com/v1`）和请求路径（如 `/items/23?view=full`）分开填写。选好鉴权方式后再输入凭据。自定义请求头每行一个，例如 `X-Tenant-Id: T01`。更换连接地址时，页面会清空鉴权凭据和自定义请求头。

- 「预览请求」会检查 JSON 和项目接口的参数。点击「发送请求」后，默认 GET 直接执行。POST、PUT、PATCH、DELETE 均需核对地址、请求头和内容，再次确认。
- 响应区显示 HTTP 状态码、耗时、正文大小及浏览器或转发服务能读取的响应头。4xx 和 5xx 的正文也会保留。取消等待、跨域错误或超时都不能保证服务器撤销已收到的写入，请核实结果再重试。
- 调试输入和响应不会写入项目缓存或导出包。请只在鉴权栏填写密钥。预览会遮住该栏，路径、查询参数、正文和普通请求头依然可见。复制响应前请检查是否含敏感数据。

**处理跨域限制**　浏览器直连需要 API 允许页面来源、方法和请求头。有的服务拒绝本地文件的来源。可先停止原来的本机服务，在项目目录用下面的命令重启，把示例地址换成可信 API 的根地址。

```sh
node dist/toolforge.cjs studio --upstream https://api.example.com/v1
```

打开终端显示的地址，在「请求调试」选择「本机转发」。转发服务只监听 `127.0.0.1`，只向启动时指定的 API 发送请求，不跟随重定向。切换服务请重启。只有本机回环地址允许 HTTP，其他服务需使用 HTTPS。

## 先体验一次库存查询

解压交付包，在项目目录运行以下命令。Mac 用户也可以双击 `demo.command`。本地演示使用虚构数据，无需账号或密钥。

```bash
node dist/toolforge.cjs demo
```

从 Git 源码首次构建时，先运行 `npm ci --ignore-scripts` 和 `npm run build`。预编译包可跳过此步。

演示在 `demo/` 中生成列出仓库、查询库存和调整库存三项操作。随后用 CLI、Skill 脚本和 MCP 客户端逐一核对请求。

| 终端显示 | 如何理解 |
|---|---|
| `4/4 preview cases passed` | 四个用例在三个入口都通过了预览检查。 |
| `BREAKING  get-stock  --warehouse is now required` | 新版接口要求必须指定仓库。 |
| `FAIL  get-stock` | 故意保留的旧调用没有仓库编号。检查器列出了 CLI、MCP 和 Skill 中需要更新的地方。 |
| `Demo passed` | 成功发现了预期问题。演示目录仍保留 v1，方便继续试用。 |

可以亲自跑一次查询。把这里的 `WH01` 换成其他仓库编号，观察请求路径如何变化。

```bash
node demo/cli.cjs get-stock --sku A001 --warehouse WH01 --x-tenant-id T01
```

看到 `"mode": "preview"` 表示只组装了请求。`/stock/A001?warehouse=WH01` 是请求路径，`X-Tenant-Id` 是实际要传给 ERP 的租户请求头。这一步不会返回真实库存。

## 接入自己的 API

准备可信的本地接口文档。以下示例使用随附的 v1，换成你自己的 JSON 或 YAML 路径即可。`--name` 用于命名工具和 Skill，请使用小写英文、数字和连字符。

```bash
node dist/toolforge.cjs generate examples/erp-v1.json --name erp -o generated
node generated/cli.cjs --help
node dist/toolforge.cjs test -o generated --cases examples/inventory-cases.json
```

使用自己的 API 时，先去掉示例的 `--cases`。生成器会为每个操作提供一条最小调用。建议再按 [示例格式](../examples/inventory-cases.json) 编写独立的预期请求，验证参数实际落在哪个请求头、路径或查询字段。使用脱敏的测试数据。

如只想开放查询库存，在生成命令后添加 `--only get-stock`。多个操作用英文逗号分隔。同一输出目录会记住这个范围。首次接入建议只选已审核的接口。

### 如何使用三项产物

| 入口 | 操作 |
|---|---|
| 命令行 | 运行 `node generated/cli.cjs get-stock --help` 查看参数。 |
| MCP | 在客户端中新建 stdio 服务，程序为 `node`，参数为 `generated/mcp.cjs` 的绝对路径。执行 `node generated/setup.cjs codex` 即可生成带本机路径的配置，详见[客户端接入](clients.md)。 |
| Skill | 把 `generated/skills/erp/` 整个目录复制到所用 Agent 的技能目录。脚本、说明和依赖都在其中。 |

**人工业务规则写在 `generated/skills/erp/references/rules.md`。** 例如，多个仓库匹配时先询问用户。重新生成会保留这份文件。自动生成的 SKILL.md、脚本或示例若被手工修改，生成器会停止，避免覆盖修改。请先另存改动，再选择新的空目录生成。复制到其他目录的 Skill 需要单独更新。

### 升级接口前先检查

```bash
node dist/toolforge.cjs check examples/erp-v2.json -o generated --cases examples/inventory-cases.json
```

检查器在内存中应用候选接口定义，重放旧的结构化输入，列出发生变化的参数、受影响的示例和缺失参数的修改提示。它不会执行文档里的命令，也不会修改旧文件。例子中应当看到退出码 2。先确认仓库编号由谁提供，再更新工具。

```bash
node dist/toolforge.cjs generate examples/erp-v2.json -o generated
node dist/toolforge.cjs test -o generated --cases examples/inventory-cases.json
```

四个子命令均支持 `--json`。成功退出码为 0，输入、生成或测试错误为 1。`check` 发现需要人工审核的变化时返回 2，便于接入 CI。

## 从 CLI、Skill 和 MCP 发送请求

下面的命令会生成[五种方法的库存示例](../examples/inventory-crud.yaml)，然后预览一次调整。默认不访问业务 API。

```sh
node dist/toolforge.cjs generate examples/inventory-crud.yaml --name stock -o stock-tools
node stock-tools/cli.cjs adjust-stock --sku A001 --x-tenant-id T01 --body '{"delta":5}'
```

先启动本机工作台，在另一个终端运行下列命令。它会向本机演示服务实际写入一次。端口如有变化，请相应修改地址。

```sh
export TOOLFORGE_BASE_URL=http://127.0.0.1:4173/__demo
node stock-tools/cli.cjs adjust-stock --sku A001 --x-tenant-id T01 --body '{"delta":5}' --live --confirm
```

- CLI 和 Skill 脚本的查询需要 `--live`。写入或删除还需要 `--confirm`。
- MCP 服务只用 `--live` 启动时，写入操作会被拒绝。启用写入需用 `--live --allow-writes` 启动，且每次写入的参数带 `"confirm": true`。例如 `adjust-stock` 接受 `{"sku":"A001","x-tenant-id":"T01","body":{"delta":5},"confirm":true}`。这是客户端提供的标志，需由客户端在用户核准后传入。请按需导出操作，并为调用者配置最小权限。
- 后台调试与生成工具的凭据独立。工具从环境变量读取 `TOOLFORGE_BASE_URL` 以及接口声明的 `TOOLFORGE_TOKEN`（Bearer）或 `TOOLFORGE_API_KEY`（请求头 API Key）。不会自动使用规范里的 `servers` 地址。不要把密钥写进规范、命令参数或示例。
- 真实请求限时 15 秒，JSON 请求体上限 1 MiB，响应正文上限 2 MiB。请自行核实业务接口的权限和副作用，包括 GET。

## 本版边界

支持 8 MiB 以内的 OpenAPI 3.0 / 3.1 或 Swagger 2.0 JSON/YAML、无环的本地引用、五种方法、标量路径参数、查询参数和请求头。JSON 请求体支持嵌套对象、数组、必填字段、枚举、基本长度和范围检查。暂不处理表单、文件上传、远程引用、一般的组合 Schema、Cookie 登录和 OAuth 授权流程。版本检查覆盖请求变化，尚未验证响应结构兼容性。

开发者可运行 `npm test` 进行构建、离线检查和本机 HTTP 测试。若环境禁止监听端口，使用 `npm run test:offline`。`npm run test:studio` 会在浏览器中验证项目导出、请求确认、直连与本机转发。默认使用 Google Chrome，也可以通过环境变量 `CHROME_PATH` 指定 Chromium 可执行文件。
