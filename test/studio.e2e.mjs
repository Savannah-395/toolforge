import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { unzipSync } from 'fflate';

const cli = 'dist/toolforge.cjs';

test(
  'ui serves the self-contained build from a temporary loopback port',
  { timeout: 15000 },
  async (t) => {
    const child = spawn(process.execPath, [cli, 'ui', '--port', '0'], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(() => child.kill());
    const [out] = await once(child.stdout, 'data');
    const addr = out.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
    assert.equal(await (await fetch(addr)).text(), readFileSync('dist/studio.html', 'utf8'));
    assert.equal((await fetch(addr + 'package.json')).status, 404);
    assert.equal((await fetch(addr, { method: 'POST' })).status, 404);
    const dir = mkdtempSync(join(tmpdir(), 'tf-demo-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const endpoint = addr + '__demo/stock/A001';
    assert.equal(
      (
        await fetch(endpoint, {
          method: 'DELETE',
          headers: { origin: 'https://elsewhere.invalid' },
        })
      ).status,
      403,
    );
    execFileSync(process.execPath, [cli, 'generate', 'examples/inventory-crud.yaml', '-o', dir]);
    const live = execFileSync(
      process.execPath,
      [
        join(dir, 'cli.cjs'),
        'adjust-stock',
        '--sku=A001',
        '--x-tenant-id=T01',
        '--body={"delta":5}',
        '--live',
        '--confirm',
      ],
      { env: { TOOLFORGE_BASE_URL: addr + '__demo' }, encoding: 'utf8' },
    );
    assert.equal(JSON.parse(live).data.quantity, 250);
    assert.equal((await (await fetch(endpoint)).json()).quantity, 250);
  },
);

test(
  'offline workspace, compatibility, import and ZIP to real CLI and MCP',
  { timeout: 60000 },
  async (t) => {
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    );
    t.after(() => browser.close());
    const p = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (request) => {
      if (/^https?:/.test(request.url())) errors.push('Unexpected external request');
    });
    await p.goto(pathToFileURL(resolve('dist/studio.html')).href);
    const get = (name) => p.getByRole('button', { name, exact: true });
    const click = (name) => get(name).click();
    const root = mkdtempSync(join(tmpdir(), 'studio-qa-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    async function archive(name, count) {
      await click('生成工具包');
      const [d] = await Promise.all([p.waitForEvent('download'), click('下载 ZIP')]);
      const bundle = unzipSync(readFileSync(await d.path()));
      const dir = join(root, name);
      for (const [file, bytes] of Object.entries(bundle)) {
        const dest = resolve(dir, file);
        assert.ok(dest.startsWith(dir + '/'));
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, bytes);
      }
      const result = JSON.parse(
        execFileSync(process.execPath, [cli, 'test', '-o', dir, '--json'], { encoding: 'utf8' }),
      );
      assert.equal(result.ok, true);
      assert.equal(result.tools, count);
      return dir;
    }
    await archive('seed', 6);
    await p.locator('.flow-outputs button').nth(1).click();
    assert.match(await p.locator('.preview .code').innerText(), /get-stock/);
    await p.locator('.tabs button').nth(2).click();
    assert.match(await p.locator('.preview .code').innerText(), /scripts\/cli/);
    await p.getByLabel('搜索接口').fill('warehouses');
    assert.equal(await p.locator('.row').count(), 1);
    await click('清空搜索');
    await click('调试请求');
    await click('预览请求');
    assert.match(await p.locator('.viewer').innerText(), /WH01/);
    await click('版本对比');
    await click('与示例 v2.0.0 对比');
    assert.match(await p.locator('.report').innerText(), /warehouse/);
    await click('将新版另存为项目');
    await click('创建新项目');
    await click('Skill 规则');
    assert.match(await p.locator('textarea').inputValue(), /多个/);
    await click('导入 API');
    await click('粘贴内容');
    await p.locator('textarea.paste').fill('not an API');
    await click('解析接口');
    await p.getByRole('alert').waitFor();
    await click('取消');
    await click('导入 API');
    await p.locator('input[type=file]').setInputFiles('examples/erp-v1.json');
    await click('添加到工作区');
    await p.getByRole('checkbox', { name: '全选当前列表' }).click();
    assert.ok(await get('生成工具包').isDisabled());
    await p.locator('.row .cb').last().click();
    await click('Skill 规则');
    await p.locator('textarea').fill('先确认仓库');
    await p.reload();
    await click('输出文件');
    await p.locator('button').filter({ hasText: 'rules.md' }).click();
    assert.match(await p.locator('.viewer .code').innerText(), /先确认仓库/);
    const dir = await archive('selected', 1);
    assert.equal(
      readFileSync(join(dir, 'skills/inventory-demo/references/rules.md'), 'utf8'),
      '先确认仓库',
    );
    await click('构建工作台');
    await click('浅色模式');
    await p.setViewportSize({ width: 390, height: 844 });
    await click('切换侧栏');
    await click('请求调试');
    await click('预览请求');
    await p.locator('.viewer .code').waitFor();
    assert.deepEqual(errors, []);
  },
);

test(
  'Studio live inventory, fixed-origin relay and direct requests from a file',
  { timeout: 45000 },
  async (t) => {
    const seen = [];
    const api = createServer(async (req, res) => {
      if (req.url.startsWith('/v1/direct')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,PATCH');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, X-API-Key, Content-Type, X-Tenant',
        );
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
        if (req.method === 'OPTIONS') return res.writeHead(204).end();
      }
      let body = '';
      for await (const b of req) body += b;
      seen.push({
        method: req.method,
        url: req.url,
        body,
        auth: req.headers.authorization,
        key: req.headers['x-api-key'],
        tenant: req.headers['x-tenant'],
      });
      res.writeHead(201, { 'Content-Type': 'application/json', 'X-Request-Id': 'trace-123' });
      res.end(
        JSON.stringify({
          stored: true,
          auth: req.headers.authorization,
          key: req.headers['x-api-key'],
          body: JSON.parse(body),
        }),
      );
    });
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    t.after(() => api.close());
    const base = 'http://127.0.0.1:' + api.address().port + '/v1';
    const server = spawn(process.execPath, [cli, 'ui', '--port', '0', '--upstream', base], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(() => server.kill());
    const [out] = await once(server.stdout, 'data');
    const addr = out.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
    const origin = new URL(addr).origin;
    const config = await (
      await fetch(addr + '__tf/config', { headers: { 'X-ToolForge': 'studio' } })
    ).json();
    const relay = (path, overrides = {}, from = origin) =>
      fetch(addr + '__tf/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: from,
          'X-ToolForge': config.session,
        },
        body: JSON.stringify({
          request: { method: 'POST', path, headers: {} },
          target: base,
          confirmed: true,
          ...overrides,
        }),
      });
    assert.equal((await relay('/abc', { confirmed: false })).status, 403);
    assert.equal((await relay('/abc', {}, 'https://elsewhere.invalid')).status, 403);
    assert.equal((await relay('/abc', { target: origin })).status, 400);
    assert.equal((await relay('/../abc')).status, 400);
    assert.equal(seen.length, 0);

    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    );
    t.after(() => browser.close());
    const p = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const click = (name) => p.getByRole('button', { name, exact: true }).click();
    const field = (name) => p.getByLabel(name, { exact: true });
    const select = (id) => field('请求接口').selectOption(id);
    const response = async (status) => {
      await p.locator('.httpcode').waitFor();
      assert.match(await p.locator('.httpcode').innerText(), new RegExp('^' + status));
      if (status !== 204)
        return JSON.parse(
          (await p.locator('.feedback .line > span:last-child').allTextContents()).join('\n'),
        );
    };
    const send = async (method, status) => {
      await click('发送请求');
      if (method !== 'GET') await click('确认发送 ' + method);
      return response(status);
    };
    await p.goto(addr);
    await click('请求调试');
    await field('连接方式').waitFor();
    assert.equal(await field('连接方式').inputValue(), 'sandbox');
    await select('adjust-stock');
    await field('JSON 请求体').fill('{"delta":5}');
    await click('发送请求');
    await click('取消');
    await select('get-stock');
    assert.equal((await send('GET', 200)).quantity, 245);
    await select('adjust-stock');
    await field('JSON 请求体').fill('{"delta":5}');
    await click('格式化');
    assert.equal((await send('POST', 200)).quantity, 250);
    if (process.env.TOOLFORGE_SHOTS) {
      await p.waitForTimeout(260);
      await p.screenshot({ path: 'docs/debug-live.png' });
    }
    await select('set-stock');
    assert.equal((await send('PUT', 200)).quantity, 150);
    await select('update-stock');
    await field('JSON 请求体').fill('{"quantity":101}');
    assert.equal((await send('PATCH', 200)).quantity, 101);
    await select('delete-stock');
    assert.ok(await p.getByRole('button', { name: '发送请求', exact: true }).isDisabled());
    await click('权限管理');
    await field('执行策略 delete-stock').selectOption('confirm');
    await click('请求调试');
    await field('连接方式').waitFor();
    await send('DELETE', 204);
    assert.match(await p.locator('.feedback').innerText(), /未返回正文/);
    await select('get-stock');
    assert.match((await send('GET', 404)).error, /not found/);
    await click('手动请求');
    await field('连接方式').selectOption('relay');
    await field('请求方法').selectOption('POST');
    await field('请求路径').fill('/echo?x=1');
    await field('JSON 请求体').fill('{"name":"测试"}');
    await field('鉴权方式').selectOption('bearer');
    await field('凭据').fill('only-in-memory');
    await p.getByText('自定义请求头', { exact: true }).click();
    await field('自定义请求头').fill('X-Tenant: WH01');
    await click('预览请求');
    assert.equal(seen.length, 0);
    assert.match(await p.locator('.feedback .code').innerText(), /WH01/);
    await click('发送请求');
    assert.doesNotMatch(await p.locator('body').innerText(), /only-in-memory/);
    await click('确认发送 POST');
    const value = await response(201);
    assert.equal(value.stored, true);
    assert.doesNotMatch(value.auth, /only-in-memory/);
    await click('响应头');
    assert.match(await p.locator('.feedback .code').innerText(), /trace-123/);
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /only-in-memory/);
    assert.deepEqual(seen[0], {
      method: 'POST',
      url: '/v1/echo?x=1',
      body: '{"name":"测试"}',
      auth: 'Bearer only-in-memory',
      tenant: 'WH01',
      key: undefined,
    });

    await p.goto(pathToFileURL(resolve('dist/studio.html')).href);
    await click('请求调试');
    await click('手动请求');
    await field('请求方法').selectOption('PUT');
    await field('请求路径').fill('/direct');
    await field('API 基础地址').fill(base);
    await field('鉴权方式').selectOption('key');
    await field('凭据').fill('example-api-key');
    await field('JSON 请求体').fill('bad');
    await click('发送请求');
    await p.getByRole('alert').waitFor();
    assert.equal(seen.length, 1);
    await field('JSON 请求体').fill('{"count":57}');
    assert.equal((await send('PUT', 201)).body.count, 57);
    assert.equal(seen.length, 2);
    assert.equal(seen[1].key, 'example-api-key');
    assert.equal(seen[1].method, 'PUT');
    await p.setViewportSize({ width: 390, height: 844 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  },
);

test(
  'Studio imports cURL and both specification families, enforces per-channel policy and reviews upgrades',
  { timeout: 45000 },
  async (t) => {
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    );
    t.after(() => browser.close());
    const p = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    await p.goto(pathToFileURL(resolve('dist/studio.html')).href);
    const click = (name) => p.getByRole('button', { name, exact: true }).click();
    const field = (name) => p.getByLabel(name, { exact: true });
    async function addFile(path) {
      await click('导入 API');
      await p.locator('dialog[open] input[type=file]').setInputFiles(path);
      await click('添加到工作区');
    }
    await click('导入 API');
    await click('cURL');
    await field('cURL 命令').fill("curl 'https://example.com");
    await click('解析接口');
    assert.match(await p.getByRole('alert').innerText(), /引号未闭合/);
    await click('填入示例');
    await field('cURL 命令').fill(
      readFileSync('examples/stock.curl', 'utf8').trim() +
        " -H 'Authorization: Bearer secret-sample' -H 'Cookie: sid=private-data'",
    );
    await click('解析接口');
    await click('添加到工作区');
    await click('请求调试');
    assert.equal(await field('API 基础地址').inputValue(), 'https://api.example.com');
    assert.equal(await field('鉴权方式').inputValue(), 'bearer');
    assert.equal(await field('凭据').inputValue(), '');
    assert.equal(await field('warehouse').inputValue(), 'WH01');
    assert.equal(await field('X-Tenant-Id').inputValue(), 'T01');
    assert.deepEqual(JSON.parse(await field('JSON 请求体').inputValue()), { delta: 5 });
    await click('预览请求');
    assert.match(await p.locator('.viewer .code').innerText(), /warehouse=WH01/);
    const cache = await p.evaluate(() => JSON.stringify(localStorage));
    assert.doesNotMatch(cache, /secret-sample|private-data|api\.example\.com|WH01|T01/);
    await click('权限管理');
    await p.getByRole('switch', { name: 'Skill post-stock-a001' }).click();
    await field('执行策略 post-stock-a001').selectOption('preview');
    const [policyFile] = await Promise.all([p.waitForEvent('download'), click('导出策略')]);
    const rules = JSON.parse(readFileSync(await policyFile.path(), 'utf8'));
    assert.deepEqual(rules['post-stock-a001'], {
      mcp: true,
      cli: true,
      skill: false,
      mode: 'preview',
    });
    await p.reload();
    await click('权限管理');
    assert.equal(await field('执行策略 post-stock-a001').inputValue(), 'preview');
    await click('请求调试');
    assert.equal(await field('API 基础地址').inputValue(), '');
    assert.ok(await p.getByRole('button', { name: '发送请求', exact: true }).isDisabled());
    await click('生成工具包');
    const [zip] = await Promise.all([p.waitForEvent('download'), click('下载 ZIP')]);
    const bytes = unzipSync(readFileSync(await zip.path()));
    const str = (k) => Buffer.from(bytes[k]).toString('utf8');
    assert.equal(
      JSON.parse(str('skills/post-stock-a001/scripts/contract.json')).operations.length,
      0,
    );
    assert.deepEqual(JSON.parse(str('policy.json')), rules);
    assert.doesNotMatch(str('contract.json'), /secret-sample|private-data|WH01|T01/);
    await addFile('examples/stock-swagger.yaml');
    assert.match(await p.locator('.source').innerText(), /Swagger 2.0/);
    assert.match(await p.locator('.row').first().innerText(), /\/v2\/stock/);
    await addFile('examples/stock-31.yaml');
    assert.match(await p.locator('.source').innerText(), /OpenAPI 3.1.1/);
    await addFile('examples/inventory-crud.yaml');
    await click('权限管理');
    await field('选择权限策略').setInputFiles('examples/policy.json');
    await click('应用策略');
    assert.equal(await field('执行策略 delete-stock').inputValue(), 'deny');
    assert.equal(
      await p.getByRole('switch', { name: 'Skill adjust-stock' }).getAttribute('aria-checked'),
      'false',
    );
    const old = JSON.parse(readFileSync('examples/erp-v1.json'));
    delete old.paths['/stock/{sku}'].post;
    await addFile({
      name: 'before.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(old)),
    });
    await click('版本对比');
    await p.locator('input[type=file]').setInputFiles('examples/erp-v1.json');
    assert.match(await p.locator('.report').innerText(), /新增写接口/);
    await click('将新版另存为项目');
    await click('创建新项目');
    await p.getByRole('button', { name: /权限管理/ }).click();
    await click('待审核');
    assert.equal(await field('执行策略 adjust-stock').inputValue(), 'deny');
    assert.ok(await field('加入工具包 adjust-stock').isDisabled());
    await field('执行策略 adjust-stock').selectOption('confirm');
    await click('已选');
    assert.equal(await field('加入工具包 adjust-stock').getAttribute('aria-checked'), 'true');
    assert.equal(await field('执行策略 adjust-stock').inputValue(), 'confirm');
    await p.setViewportSize({ width: 390, height: 844 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  },
);

test(
  'English Studio preserves edits across languages and exports usable client configs',
  { timeout: 30000 },
  async (t) => {
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    );
    t.after(() => browser.close());
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(3500);
    await page.goto(pathToFileURL(resolve('dist/studio.html')).href);
    const button = (name) => page.getByRole('button', { name, exact: true });
    const click = (name) => button(name).click();
    await page.getByRole('heading', { name: 'Builder', exact: true }).waitFor();
    assert.doesNotMatch(
      (await page.locator('body').innerText()).replace('中文', ''),
      /\p{Script=Han}/u,
    );
    for (const section of [
      'Endpoints',
      'Request lab',
      'Compare versions',
      'Permissions',
      'Connect a client',
      'Output files',
      'Skill rules',
    ]) {
      await page.locator('nav').getByRole('button', { name: section }).click();
      assert.doesNotMatch(
        (await page.locator('main').innerText()).replace('中文', ''),
        /\p{Script=Han}/u,
        section,
      );
    }
    const rules = 'Review changes with the inventory team. 手写规则';
    await page.getByLabel('Skill rules', { exact: true }).fill(rules);
    await click('Request lab');
    await page.getByLabel('Endpoint', { exact: true }).selectOption('adjust-stock');
    await page.getByLabel('JSON body').fill('{"delta":11}');
    await click('切换到中文');
    assert.equal(await page.getByLabel('JSON 请求体').inputValue(), '{"delta":11}');
    await page.reload();
    await click('Skill 规则');
    assert.equal(await page.getByLabel('Skill 规则', { exact: true }).inputValue(), rules);
    await click('Switch to English');
    await click('Connect a client');
    assert.ok(await button('Download config').isDisabled());
    await page.getByLabel('Operating system').selectOption('Windows');
    await page.getByLabel('Bundle directory').fill('relative');
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Bundle directory').fill('C:\\My tools\\inventory\\');
    await click('VS Code');
    const [download] = await Promise.all([page.waitForEvent('download'), click('Download config')]);
    assert.equal(download.suggestedFilename(), 'inventory-vscode.json');
    assert.deepEqual(JSON.parse(readFileSync(await download.path(), 'utf8')), {
      servers: {
        inventory: { type: 'stdio', command: 'node', args: ['C:\\My tools\\inventory\\mcp.cjs'] },
      },
    });
    await click('Builder');
    const toggle = page.getByRole('checkbox', { name: 'Select all visible endpoints' });
    await toggle.click();
    await toggle.click();
    await click('Connect a client');
    await page.getByText('Enable MCP for a selected endpoint in Permissions.').waitFor();
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  },
);

test(
  'website examples, installation commands, video chapters and hosted Studio',
  { timeout: 35000 },
  async (t) => {
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    );
    t.after(() => browser.close());
    const p = await browser.newPage({
      locale: 'en-US',
      reducedMotion: 'reduce',
      viewport: { width: 1360, height: 820 },
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.setDefaultTimeout(6000);
    const origin = 'https://toolforge.test';
    await p.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const file = url.pathname.split('/').at(-1) || 'index.html';
      if (url.origin !== origin || !/^[\w.-]+$/.test(file)) return route.abort();
      if (file === 'favicon.ico') return route.fulfill({ status: 204 });
      // Browsers seek by byte range when jumping straight to a chapter.
      if (['demo.mp4', 'demo-zh.mp4'].includes(file) && route.request().headers().range) {
        const bytes = readFileSync(resolve('public', file));
        const [, from, to] = route
          .request()
          .headers()
          .range.match(/^bytes=(\d+)-(\d*)$/);
        const end = to ? Math.min(Number(to), bytes.length - 1) : bytes.length - 1;
        return route.fulfill({
          status: 206,
          body: bytes.subarray(Number(from), end + 1),
          contentType: 'video/mp4',
          headers: {
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${from}-${end}/${bytes.length}`,
          },
        });
      }
      return route.fulfill({ path: resolve('public', file) });
    });
    await p.goto(origin + '/toolforge/');
    const source = p.locator('#source');
    assert.equal(JSON.parse(await source.textContent()).name, 'get-stock');
    await p.locator('#tools button').nth(1).click();
    assert.match(await source.innerText(), /node cli\.cjs get-stock/);
    await p.locator('#tools button').nth(2).click();
    assert.match(await source.innerText(), /scripts\/cli\.cjs get-stock/);
    assert.match(
      await p.locator('#cmd').textContent(),
      /releases\/download\/v1\.0\.0\/toolforge-local-1\.0\.0\.tgz studio/,
    );
    await p.locator('#modes button').nth(1).click();
    assert.equal(await p.locator('#cmd').innerText(), 'docker compose up --build');
    await p.locator('.chapters button').nth(2).click();
    if (
      await p.evaluate(() =>
        document.querySelector('video').canPlayType('video/mp4; codecs="avc1.640028"'),
      )
    ) {
      await p.waitForFunction(
        () =>
          document.querySelector('video').currentTime > 24.5 &&
          document.querySelector('video').readyState >= 2,
      );
      assert.equal(await p.locator('video').evaluate((v) => Math.round(v.duration)), 49);
      const video = p.locator('video');
      assert.equal(
        await video.evaluate((v) => v.currentSrc),
        await p.locator('.chapters a').evaluate((a) => a.href),
      );
      assert.ok(await video.evaluate((v) => !v.muted && v.volume > 0));
      await p.waitForFunction(
        () => document.querySelector('video').webkitAudioDecodedByteCount > 0,
      );
      await video.evaluate((v) => {
        for (const track of v.textTracks) track.mode = 'hidden';
      });
      await p.waitForFunction(() =>
        Array.from(document.querySelector('video').textTracks).every(
          (track) => track.cues?.length > 0,
        ),
      );
      assert.deepEqual(
        await video.evaluate((v) => Array.from(v.textTracks, (track) => track.language)),
        ['en', 'zh'],
      );
      const link = p.locator('.chapters a');
      assert.equal(await link.getAttribute('download'), 'ToolForge-Demo-EN.mp4');
      await p.locator('#language').click();
      await p.waitForFunction(() => {
        const v = document.querySelector('video');
        return (
          v.currentSrc.endsWith('/demo-zh.mp4') &&
          v.currentTime > 24.5 &&
          !v.paused &&
          v.readyState >= 2
        );
      });
      assert.match(await p.locator('#audio-info').innerText(), /中文旁白/);
      assert.equal(await link.getAttribute('download'), 'ToolForge-Demo-ZH.mp4');
      assert.equal(await video.evaluate((v) => v.currentSrc), await link.evaluate((a) => a.href));
      const pausedAt = await video.evaluate((v) => {
        v.pause();
        return v.currentTime;
      });
      await p.locator('#language').click();
      await p.waitForFunction((position) => {
        const v = document.querySelector('video');
        return (
          new URL(v.currentSrc || location.href).pathname.endsWith('/demo.mp4') &&
          v.paused &&
          Math.abs(v.currentTime - position) < 0.1
        );
      }, pausedAt);
      assert.equal(await link.getAttribute('download'), 'ToolForge-Demo-EN.mp4');
    }
    await p.setViewportSize({ width: 375, height: 810 });
    await p.locator('#language').click();
    await p.goto(origin + '/toolforge/?lang=zh#demo');
    assert.equal(await p.locator('video').getAttribute('src'), 'demo-zh.mp4');
    assert.equal(await p.locator('.chapters a').getAttribute('href'), 'demo-zh.mp4');
    assert.ok(await p.locator('video').evaluate((v) => v.paused));
    await p.locator('#menu').click();
    await p.locator('nav a[href="#install"]').click();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.locator('.primary').click();
    await p.getByRole('heading', { name: '构建工作台' }).waitFor();
    await p.waitForFunction(() => localStorage.getItem('tf-remember') === 'no');
    assert.equal(await p.evaluate(() => localStorage.getItem('tf-projects-v1')), null);
    assert.deepEqual(errors, []);
  },
);
