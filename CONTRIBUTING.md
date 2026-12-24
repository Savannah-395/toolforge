# Contributing to ToolForge

Use Node.js 22 or 24 and a clean checkout. The lockfile pins development dependencies.

```sh
npm ci --ignore-scripts
npm run format:check
npm test
npm run test:studio
npm run demo
```

- `npm test` builds the distribution and uses temporary directories and loopback HTTP servers. On macOS and Linux it also runs the packed CLI with an isolated, offline npx cache.
- `npm run test:offline` checks the core and import suites without listening on a port.
- `npm run test:studio` runs Chrome. Set `CHROME_PATH` if you use another Chromium binary.
- For Docker changes, run `docker compose up --build -d --wait`, verify `curl -fsS http://127.0.0.1:4173/healthz` and run `docker compose down`.
- `npm run release` builds the tracked source ZIP, executable npm archive, standalone HTML, demo video and checksums under `release/`. Run it from a clean Git checkout with all intended source files tracked. It makes no upload.

## Website and demo

`npm run site` builds `public/` from `site/` and the current Studio. Open `public/index.html`, or serve that directory with a local HTTP server to test video chapters, copying and the link to Studio. The build generates the example MCP schema over stdio, validates the CLI preview, and reads the Skill reference.

The public website is served from the root of the `gh-pages` branch. Build with `npm run site` and publish the contents of `public/` to that branch. The [CI template](automation/ci.yml) and [Pages template](automation/pages.yml) are optional examples. They are inactive in this checkout. To use them in a fork, place the desired files under `.github/workflows/` and, for the Pages template, [select GitHub Actions as the publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). The MP4 contains English and Chinese captions. Keep both WebVTT files in sync when editing the walkthrough.

## Where to make a change

The [compiler](src/compiler.ts) and [cURL parser](src/curl.ts) feed the [request model](src/model.ts). The [runtime](src/runtime.ts) and [Studio](web/index.tsx) share policy and client configuration code. Both generators use the [same templates](src/templates.ts).

When adding behavior, include a regression test and a minimal synthetic example. For Studio changes, check both languages, desktop and mobile widths, and the standalone HTML. Include screenshots when they explain a change. Use `npm run format` before submitting.

Please keep real API traffic, credentials, private specifications, generated bundles and dependency folders out of issues and pull requests. Read the [security guidance](SECURITY.md) before reporting sensitive problems.
