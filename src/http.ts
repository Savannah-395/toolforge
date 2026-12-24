import { methods, type Preview } from './model.js';

export function baseURL(raw: string) {
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    /[?#]/.test(raw) ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
  ) {
    throw new Error(
      'Use an HTTPS base URL without credentials, query or fragment. HTTP is allowed on loopback only.',
    );
  }
  return url.href.replace(/\/+$/, '');
}
export function destination(base: string, path: string) {
  const root = baseURL(base);
  if (!/^\/(?!\/)/.test(path) || /[\\#\u0000-\u001f]/.test(path))
    throw new Error('Invalid request path');
  const url = new URL(root + path);
  if (!url.href.startsWith(root + '/') || url.origin !== new URL(root).origin)
    throw new Error('Unexpected request destination');
  return url.href;
}
export function requestHeaders(fields: Record<string, string>) {
  const headers = new Headers();
  if (!fields || Array.isArray(fields) || typeof fields !== 'object')
    throw new Error('Expected HTTP headers');
  for (const [k, v] of Object.entries(fields)) {
    if (
      typeof v !== 'string' ||
      /^(?:host|cookie2?|set-cookie|proxy-.*|connection|content-length|transfer-encoding|upgrade|expect|te|trailer|keep-alive|sec-.*|origin|referer|forwarded|x-forwarded-.*|x-http-method.*|x-method-override|x-original-url|x-rewrite-url|access-control-.*)$/i.test(
        k,
      ) ||
      headers.has(k)
    )
      throw new Error('Invalid or duplicate header: ' + k);
    try {
      headers.set(k, v);
    } catch {
      throw new Error('Invalid value for header ' + k);
    }
  }
  return headers;
}

export interface Reply {
  status: number;
  statusText: string;
  bytes: number;
  duration: number;
  headers: Record<string, string>;
  text: string;
}
export async function exchange(base: string, req: Preview, signal?: AbortSignal): Promise<Reply> {
  if (!methods.includes(req.method)) throw new Error('Unsupported HTTP method');
  const headers = requestHeaders(req.headers);
  const body = req.body === undefined ? undefined : JSON.stringify(req.body);
  if (body !== undefined) {
    if (req.method === 'GET') throw new Error('GET cannot have a body');
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (
      !/^application\/(?:[\w.+-]+\+)?json(?:\s*;\s*charset=utf-8)?$/i.test(
        headers.get('Content-Type')!,
      )
    )
      throw new Error('Expected JSON Content-Type');
    if (new TextEncoder().encode(body).length > 1024 * 1024)
      throw new Error('Request body exceeds 1 MiB');
  }
  const timer = AbortSignal.timeout(15000);
  const started = performance.now();
  const res = await fetch(destination(base, req.path), {
    method: req.method,
    headers,
    body,
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: signal ? AbortSignal.any([timer, signal]) : timer,
  });
  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  let bytes = 0,
    text = '';
  if (reader)
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new Error('Response exceeds 2 MiB');
      }
      text += decoder.decode(value, { stream: true });
    }
  text += decoder.decode();
  const safe: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    if (!/cookie|authorization|token|api-key/i.test(k)) safe[k] = v;
  });
  return {
    status: res.status,
    statusText: res.statusText,
    headers: safe,
    text,
    bytes,
    duration: Math.round(performance.now() - started),
  };
}
