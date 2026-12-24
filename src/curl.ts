import { methods, slug, type Method } from './model.js';
import { baseURL } from './http.js';

export type CurlSample = { base: string; fields: Record<string, string> };
export function isCurl(text: string) {
  return /^\s*curl(?:\s|$)/.test(text);
}

// Tokenize one command as data. Deliberately never consult a shell, files or the environment.
function tokens(text: string) {
  const args: string[] = [];
  let quote = '',
    word = '',
    started = false;
  function flush() {
    if (started) args.push(word);
    word = '';
    started = false;
  }
  const line = text.trim().replace(/\r\n/g, '\n');
  if (!isCurl(line)) throw new Error('Paste a single command starting with curl.');
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote !== "'" && ch === '\\') {
      const next = line[++i];
      if (next === undefined) throw new Error('Incomplete cURL command.');
      if (next === '\n') continue;
      if (quote === '"' && !'$"\`\\'.includes(next)) word += '\\';
      word += next;
      started = true;
      continue;
    }
    if (quote !== "'" && (ch === '\`' || (ch === '$' && /[\w({']/.test(line[i + 1] ?? ''))))
      throw new Error('Shell variables, command substitution and scripts are unsupported.');
    if (quote) {
      if (ch === quote) quote = '';
      else word += ch;
      continue;
    }
    if (/[;&|<>\n\r]/.test(ch)) throw new Error('Paste one command without pipes or redirects.');
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    started = true;
    if (ch === "'" || ch === '"') quote = ch;
    else word += ch;
  }
  if (quote) throw new Error('Unclosed quote in cURL command.');
  flush();
  return args.slice(1);
}
function infer(value: unknown, depth = 0): Record<string, unknown> {
  if (depth > 22) throw new Error('Too many nested JSON levels.');
  if (value === null) return {};
  if (Array.isArray(value)) {
    const items = value.map((v) => infer(v, depth + 1));
    const first = JSON.stringify(items[0]);
    return {
      type: 'array',
      items: items.every((v) => JSON.stringify(v) === first) ? (items[0] ?? {}) : {},
    };
  }
  if (typeof value === 'object') {
    const properties = Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, infer(v, depth + 1)]),
    );
    return { type: 'object', properties, required: Object.keys(properties) };
  }
  return { type: Number.isSafeInteger(value) ? 'integer' : typeof value };
}

export function curlInput(text: string) {
  const args = tokens(text);
  let url = '',
    verb = '',
    data: string | undefined,
    media = '',
    get = false;
  const headers: string[] = [];
  const fields: Record<string, string> = {};
  const params: object[] = [];
  let auth: Record<string, string> | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (
      [
        '--compressed',
        '-s',
        '-S',
        '-sS',
        '--silent',
        '--show-error',
        '--fail',
        '-f',
        '-i',
        '--include',
        '--globoff',
        '-g',
      ].includes(arg)
    )
      continue;
    if (arg === '-G' || arg === '--get') {
      get = true;
      continue;
    }
    const short = arg.match(/^(-[XHdb])(.+)$/s);
    const long = arg.match(/^(--[\w-]+)=(.*)$/s);
    const key = short?.[1] ?? long?.[1] ?? arg;
    const val = () => {
      const value = short?.[2] ?? long?.[2] ?? args[++i];
      if (value === undefined || value.startsWith('@'))
        throw new Error('Missing argument or external file reference.');
      return value;
    };
    if (key === '-b' || key === '--cookie') {
      val(); // discard cookies, including browser exports
      continue;
    }
    if (key === '-X' || key === '--request') {
      if (verb) throw new Error('Specify just one HTTP method.');
      verb = val().toUpperCase();
      if (!methods.includes(verb as Method)) throw new Error('Unsupported HTTP method.');
    } else if (key === '-H' || key === '--header') headers.push(val());
    else if (['-d', '--data', '--data-binary', '--data-raw', '--json'].includes(key)) {
      if (data !== undefined) throw new Error('Only one JSON body is supported.');
      data = val();
    } else if (key === '--url' || !arg.startsWith('-')) {
      if (url) throw new Error('Only one URL is supported.');
      url = key === '--url' ? val() : arg;
    } else throw new Error('Unsupported cURL option. Keep the URL, -X, -H, -d or --json.');
  }
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('Enter an absolute HTTP or HTTPS URL.');
  }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.hash)
    throw new Error('Use HTTP(S) without user information or a fragment.');
  const base = baseURL(u.origin);
  if (get && data !== undefined) {
    if (verb && verb !== 'GET') throw new Error('Conflicting HTTP methods.');
    for (const [k, v] of new URLSearchParams(data)) u.searchParams.append(k, v);
    data = undefined;
  }
  const method = verb || (data === undefined ? 'GET' : 'POST');
  const sensitive =
    /authorization|token|api[-_]?key|secret|password|credential|signature|session|cookie/i;
  function param(name: string, location: string, value: string) {
    const key = slug(name);
    if (!key || Object.hasOwn(fields, key)) throw new Error('Duplicate or invalid parameter.');
    if (sensitive.test(name))
      throw new Error(
        'Move credentials out of the URL and parameters into authentication settings.',
      );
    fields[key] = value;
    params.push({ name, in: location, required: true, schema: { type: 'string' } });
  }
  for (const [name, value] of u.searchParams) param(name, 'query', value);
  for (const h of headers) {
    const at = h.indexOf(':');
    if (at < 1 || /[\r\n]/.test(h)) throw new Error('Check the cURL headers.');
    const name = h.slice(0, at).trim(),
      value = h.slice(at + 1).trim();
    if (/^content-type$/i.test(name)) {
      media = value.split(';')[0].trim().toLowerCase();
      continue;
    }
    if (
      /^(cookie2?|set-cookie|user-agent|referer|origin|content-length|host|connection|accept-encoding|sec-.*|proxy-.*)$/i.test(
        name,
      )
    )
      continue;
    if (sensitive.test(name)) {
      if (auth) throw new Error('Only one authentication scheme is supported.');
      if (/^authorization$/i.test(name)) {
        if (!/^bearer\s+/i.test(value)) throw new Error('Use a Bearer token or an API key header.');
        auth = { type: 'http', scheme: 'bearer' };
      } else auth = { type: 'apiKey', in: 'header', name };
      continue;
    }
    param(name, 'header', value);
  }
  let requestBody;
  if (data !== undefined) {
    if (method === 'GET' || (media && !/^application\/(?:[\w.+-]+\+)?json$/.test(media)))
      throw new Error('Send JSON with a method other than GET.');
    let body;
    try {
      body = JSON.parse(data);
    } catch {
      throw new Error('cURL requires a valid JSON body.');
    }
    fields.body = JSON.stringify(body, (_key, value) => (sensitive.test(_key) ? null : value), 2);
    requestBody = {
      required: true,
      content: { [media || 'application/json']: { schema: infer(body) } },
    };
  }
  const id = slug(method + '-' + u.pathname)
    .slice(0, 63)
    .replace(/-+$/, '');
  const root = {
    openapi: '3.1.0',
    info: { title: id, version: '1.0.0' },
    ...(auth
      ? { components: { securitySchemes: { credential: auth } }, security: [{ credential: [] }] }
      : {}),
    paths: {
      [u.pathname]: {
        [method.toLowerCase()]: {
          operationId: id,
          summary: id,
          parameters: params,
          requestBody,
          responses: { default: { description: 'Response' } },
        },
      },
    },
  };
  return {
    source: JSON.stringify(root, null, 2),
    sample: { base, fields },
    method,
    path: u.pathname,
  };
}
