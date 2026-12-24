import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { baseURL, exchange } from './http.js';
import { methods, type Preview } from './model.js';

function respond(res: ServerResponse, status: number, data?: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data === undefined ? undefined : JSON.stringify(data));
}
async function read(req: IncomingMessage) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? ''))
    throw new Error('Expected JSON');
  let length = 0;
  const buffers: Buffer[] = [];
  for await (const part of req) {
    length += part.length;
    if (length > 1100 * 1024) throw new Error('Request too large');
    buffers.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(buffers).toString('utf8'));
  } catch {
    throw new Error('Invalid JSON');
  }
}

function inventory() {
  const stock = new Map([
    ['A001', 245],
    ['A002', 80],
  ]);
  return async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const route = url.pathname.slice('/__demo'.length);
    const match = /^\/stock\/([^/]+)$/.exec(route);
    if (!match) {
      if (req.method === 'GET') {
        if (route === '/warehouses')
          return respond(res, 200, [
            { id: 'WH01', name: '上海仓' },
            { id: 'WH02', name: '苏州仓' },
          ]);
        if (route === '/products')
          return respond(
            res,
            200,
            [...stock].map(([sku, quantity]) => ({ sku, quantity })),
          );
        if (/^\/(shipments|movements|categories|suppliers|orders)$/.test(route))
          return respond(res, 200, []);
        if (route === '/products/1001')
          return respond(res, 200, { id: 1001, sku: 'A001', name: '示例商品' });
        if (route === '/orders/1001')
          return respond(res, 200, { id: 1001, sku: 'A001', status: 'shipped' });
      }
      return respond(res, 404, { error: 'Unknown inventory route' });
    }
    const sku = decodeURIComponent(match[1]);
    if (req.method === 'GET') {
      const current = stock.get(sku);
      if (current === undefined) return respond(res, 404, { error: 'Stock record not found', sku });
      return respond(res, 200, { sku, quantity: current, warehouse: 'WH01' });
    }
    if (req.method === 'DELETE') {
      if (!stock.delete(sku)) return respond(res, 404, { error: 'Stock record not found', sku });
      return respond(res, 204);
    }
    if (!['POST', 'PATCH', 'PUT'].includes(req.method!))
      return respond(res, 405, { error: 'Unsupported method' });
    const body = await read(req);
    const current = stock.get(sku);
    if (req.method === 'PATCH' && current === undefined)
      return respond(res, 404, { error: 'Stock record not found', sku });
    const amount = req.method === 'POST' ? body?.delta : body?.quantity;
    const quantity = req.method === 'POST' ? (current ?? 0) + amount : amount;
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(quantity) || quantity < 0)
      return respond(res, 422, { error: 'Expected nonnegative final inventory' });
    stock.set(sku, quantity);
    return respond(res, current === undefined ? 201 : 200, { sku, quantity, warehouse: 'WH01' });
  };
}

function openBrowser(url: string) {
  const [cmd, ...args] =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
        : ['xdg-open', url];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.once('error', () => console.warn('Open the Studio address above in a browser.'));
  child.unref();
}
export async function studio(raw: string, upstream?: string, open = false) {
  const container = process.env.TOOLFORGE_CONTAINER === '1';
  const publicPort = container ? process.env.TOOLFORGE_PUBLIC_PORT : undefined;
  if (
    publicPort !== undefined &&
    (!/^[1-9][0-9]{0,4}$/.test(publicPort) || Number(publicPort) > 65535)
  )
    throw new Error('Invalid public port');
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 0 || port > 65535)
    throw new Error('Expected a port between 0 and 65535');
  const page = readFileSync(join(__dirname, 'studio.html'));
  const root = upstream ? baseURL(upstream) : undefined;
  const session = randomUUID();
  const demo = inventory();
  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host;
      const expected = publicPort ?? String(req.socket.localPort);
      const permitted = ['127.0.0.1:' + expected, 'localhost:' + expected];
      if (
        req.url === '/healthz' &&
        req.method === 'GET' &&
        host === '127.0.0.1:' + req.socket.localPort
      )
        return respond(res, 200, { ok: true });
      if (!host || !permitted.includes(host)) return respond(res, 403, { error: 'Invalid host' });
      const origin = 'http://' + host;
      if (req.url === '/healthz' && req.method === 'GET') return respond(res, 200, { ok: true });
      if (req.method === 'GET' && ['/', '/studio.html'].includes(req.url ?? '')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        });
        res.end(page);
        return;
      }
      if (req.url === '/__tf/config' && req.method === 'GET') {
        if (
          req.headers['x-toolforge'] !== 'studio' ||
          (req.headers.origin && req.headers.origin !== origin)
        )
          return respond(res, 403, { error: 'Use Studio' });
        return respond(res, 200, { upstream: root, session });
      }
      if (req.url?.startsWith('/__demo/')) {
        // The generated Node CLI sends no Origin. Browser writes must come from Studio.
        if (
          req.method !== 'GET' &&
          ((req.headers.origin !== undefined && req.headers.origin !== origin) ||
            (req.headers['sec-fetch-site'] !== undefined &&
              req.headers['sec-fetch-site'] !== 'same-origin'))
        )
          return respond(res, 403, { error: 'Use Studio' });
        return await demo(req, res, new URL(req.url, origin));
      }
      if (req.url === '/__tf/send' && req.method === 'POST' && root) {
        if (req.headers.origin !== origin || req.headers['x-toolforge'] !== session)
          return respond(res, 403, { error: 'Reload the Studio session' });
        const {
          request,
          confirmed,
          target,
        }: { request: Preview; confirmed: boolean; target: string } = await read(req);
        if (
          target !== root ||
          typeof request?.path !== 'string' ||
          !methods.includes(request.method)
        )
          return respond(res, 400, { error: 'Check pinned API and method' });
        if (request.method !== 'GET' && confirmed !== true)
          return respond(res, 403, { error: 'Confirmation required' });
        // A client may choose a route but cannot choose a different server or follow a redirect.
        const ctrl = new AbortController();
        res.on('close', () => ctrl.abort());
        const data = await exchange(root, request, ctrl.signal);
        return respond(res, 200, data);
      }
      res.writeHead(404).end();
    } catch (e) {
      if (!res.headersSent && !res.destroyed) respond(res, 400, { error: (e as Error).message });
    }
  });
  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(port, container ? '0.0.0.0' : '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address !== 'string') {
        const url = 'http://127.0.0.1:' + (publicPort ?? address.port) + '/';
        console.log('ToolForge Studio  ' + url);
        if (open && !container) openBrowser(url);
      }
      ok();
    });
  });
}
