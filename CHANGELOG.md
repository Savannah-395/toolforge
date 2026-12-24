# Changelog

## 1.0.0

- First public release. Download the standalone Studio, a complete source and prebuilt ZIP, the npx archive and checksums from [GitHub Releases](https://github.com/Savannah-395/toolforge/releases/tag/v1.0.0).
- Open the [bilingual website](https://savannah-395.github.io/toolforge/) to explore generated outputs, launch Studio and watch the subtitled inventory demo. The hosted editor uses session-only project storage by default.
- Build the site locally with `npm run site`. Its examples come from a generated inventory bundle and a live MCP stdio session during the build.
- Use a single package version across the CLI, generated MCP server, verifier and Studio. Regenerate older bundles before running the 1.0 verifier.

## 0.5.0

- Switch Studio between English and Simplified Chinese. Language preferences persist locally. Imported API names, custom Skill rules and pending edits stay intact.
- Run Studio from a packed npm archive, a checkout, a standalone HTML file or Docker Compose. The `studio` command also accepts the previous `ui` alias.
- Create preview-mode MCP settings for Codex, Claude Desktop, Claude Code, Cursor, VS Code and OpenClaw from Studio or the new `client` and `setup.cjs` commands.
- Build a source ZIP, npm archive, standalone Studio and checksums with `npm run release`. The CI template covers Node.js 22 and 24, launched browser flows, local npx startup and Docker Compose.

**Upgrading from 0.4** — regenerate your bundle with the same input, output directory and policy to add `setup.cjs` and the new runtime. Keep a backup of hand-edited files. The verifier compares generated scripts with the current generator. For an exported ZIP, rebuild it in Studio and extract to a new directory. Refresh the page at the same origin to keep browser projects.

## 0.4.0

Added cURL import, OpenAPI 3.1 and Swagger 2.0 support, per-endpoint permissions and upgrade review for changed write routes.

## 0.3.0

Added live request debugging, JSON bodies, HTTP write methods, a pinned relay and a local inventory API.

## 0.2.0

Added Studio, visual endpoint selection, tool previews and ZIP exports.

## 0.1.0

Introduced the compiler, portable CLI, MCP and Skill bundles, example replay and upgrade checks.
