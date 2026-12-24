![ToolForge 将一份 API 定义转换为 MCP 服务、CLI 和 Agent Skill](docs/banner.svg)

# ToolForge 中文入门

导入 OpenAPI、Swagger 或一条 cURL，生成 **MCP 服务、CLI 和 Agent Skill**。先预览三个入口会发出什么请求。接口升级时，用旧调用检查新版规范，找出需要改动的参数。

[品牌官网](https://savannah-395.github.io/toolforge/?lang=zh) · [在线工作台](https://savannah-395.github.io/toolforge/studio.html?lang=zh) · [观看演示](https://savannah-395.github.io/toolforge/?lang=zh#demo) · [下载 v1.0](https://github.com/Savannah-395/toolforge/releases/tag/v1.0.0)

[English](README.md) · [快速开始](#快速开始) · [客户端接入](#接入-agent) · [完整指南](docs/guide.zh-CN.md) · [v1.0.0](CHANGELOG.md) · [Apache-2.0](LICENSE)

![ToolForge 中的库存接口与 MCP 预览](docs/studio-zh.png)

[浅色主题](docs/studio-light.png) · [手机界面](docs/studio-mobile.png) · [权限管理](docs/permissions-zh.png) · [真实请求调试](docs/debug-live.png)

## 快速开始

**在线试用**可以直接打开[工作台](https://savannah-395.github.io/toolforge/studio.html?lang=zh)，使用内置样例或脱敏规范。网页版默认只在当前会话保留项目。

**本机启动**需要 Node.js 22 或更高版本。下面这条命令会从 GitHub Releases 下载指定版本的安装包，并启动工作台和本机演示 API。

```sh
npx --yes https://github.com/Savannah-395/toolforge/releases/download/v1.0.0/toolforge-local-1.0.0.tgz studio
```

**离线启动**时，在已下载的 `.tgz` 所在目录运行下面这条命令。

```sh
npx --yes --offline ./toolforge-local-1.0.0.tgz studio
```

**从源码运行时**，在项目根目录执行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm run studio
```

打开[本机工作台](http://127.0.0.1:4173/)，用右上角的语言按钮切换中英文。进入「请求调试」，选择 `POST /stock/{sku}` 和「本地演示 API」，给 `A001` 发送 `{"delta":5}`。确认后库存会从 245 变成 250，重启服务即可还原。

启动时可加 `--no-open` 禁止自动打开浏览器，或加 `--port 4180` 指定端口。只需要离线导入、预览和打包时，直接打开 `ToolForge-Studio.html` 即可。导出的工具需要 Node.js 22+。

### Docker

```sh
docker compose up --build
```

[Compose 配置](compose.yaml)默认只把 4173 端口映射到本机 `127.0.0.1`。换端口可用 `TOOLFORGE_PORT=4180 docker compose up --build`，访问 `/healthz` 检查状态，用 `docker compose down` 停止服务。工作台适合单人本机使用，请勿直接暴露到公网。项目保存在浏览器里，演示数据保存在内存里。

## 接入 Agent

在「权限管理」勾选需要的接口和工具，点击「生成工具包」。解压 ZIP 后，在「客户端接入」中填写本机路径，即可复制或下载配置。也可以从项目根目录生成示例，直接获取带绝对路径的配置。

```sh
node dist/toolforge.cjs generate examples/erp-v1.json --name erp -o generated
node dist/toolforge.cjs test -o generated
node generated/setup.cjs codex
```

![客户端接入页的 Codex 配置示例](docs/clients-zh.png)

将输出中的服务条目合并到现有配置，保留其他服务并重新加载客户端。默认只预览请求，配置里不含密钥。下表中的链接指向各客户端的配置说明。

| 客户端 | 替换命令中的 `codex` | 配置文件 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `codex` | `~/.codex/config.toml` |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | `claude-desktop` | `claude_desktop_config.json` |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `claude-code` | `.mcp.json` |
| [Cursor](https://cursor.com/docs/context/mcp) | `cursor` | `.cursor/mcp.json` |
| [VS Code](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration) | `vscode` | `.vscode/mcp.json` |
| [OpenClaw](https://docs.openclaw.ai/cli/mcp) | `openclaw` | `~/.openclaw/openclaw.json` |

安装 Skill 时，把 `generated/skills/erp/` 整个文件夹复制到客户端的 Skills 目录。例如 [Codex](https://developers.openai.com/codex/skills/) 项目里可放到 `.agents/skills/erp/`，[Claude Code](https://code.claude.com/docs/en/skills) 项目里可放到 `.claude/skills/erp/`。在 `references/rules.md` 写业务规则，重新生成时会保留。

## 试试版本对比

在上面的示例里，v1 的仓库编号可以省略，[v2 规范](examples/erp-v2.json)将它改成了必填。用下面的命令检查旧调用。

```sh
node dist/toolforge.cjs check examples/erp-v2.json -o generated --cases examples/inventory-cases.json
```

命令会指出 `get-stock` 缺少 `warehouse`，分别列出 CLI、MCP 和 Skill 的修改位置。退出码 **2** 表示需要检查兼容性，原工具包保持不变。想一次跑完生成、自检和升级演示，可以执行 `npm run demo`。

## 能力与限制

- 支持 [OpenAPI 3.0](examples/inventory-crud.yaml)、[OpenAPI 3.1](examples/stock-31.yaml)、[Swagger 2.0](examples/stock-swagger.yaml) 和[单条 cURL](examples/stock.curl)。cURL 只按文本解析。具体范围见[中文指南](docs/guide.zh-CN.md)。
- 可以预览或调试 GET、POST、PUT、PATCH 和 DELETE。点击「发送请求」会访问选定的服务，请先核实目标地址和凭据。
- [权限策略](examples/policy.json)可分别控制三个入口。真实写入需要确认，DELETE 默认仅预览。业务服务端仍需独立鉴权和授权。

[参与开发](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [更新记录](CHANGELOG.md) · [客户端详细配置](docs/clients.md)
