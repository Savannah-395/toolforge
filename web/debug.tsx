import { tr } from './locale.js';
import { useEffect, useRef, useState } from 'react';
import {
  IconWorld,
  IconSend,
  IconTerminal2,
  IconLock,
  IconRefresh,
  IconX,
  IconAlertTriangle,
  IconClock,
  IconPlugConnected,
  IconEye,
  IconDatabase,
  IconChevronDown,
} from '@tabler/icons-react';
import { Code, Copy, Modal } from './components.js';
import { defaults, err, parseValues } from './data.js';
import { baseURL, destination, exchange, requestHeaders, type Reply } from '../src/http.js';
import { methods, type Method, type Operation, type Preview } from '../src/model.js';
import { access } from '../src/policy.js';
import type { CurlSample } from '../src/curl.js';
import { bodySample } from '../src/body.js';

type Config = { session: string; upstream?: string };
type Job = { root: string; url: string; request: Preview; relay: boolean; mask: string[] };
type Mode = 'sandbox' | 'direct' | 'relay';
type Pane = '响应体' | '响应头' | '请求预览';
function pretty(text: string) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
const sensitive = /authorization|cookie|token|key|secret|password|credential|signature/i;
function maskText(text: string, secrets: string[]) {
  for (const v of secrets)
    if (v) {
      const escaped = JSON.stringify(v).slice(1, -1);
      text = text.replaceAll(escaped, '••••••').replaceAll(v, '••••••');
    }
  return text;
}
function summary(req: Preview, mask: string[], url?: string) {
  return JSON.stringify(
    {
      method: req.method,
      ...(url ? { url } : { path: req.path }),
      body: req.body,
      headers: Object.fromEntries(
        Object.entries(req.headers).map(([k, v]) => [
          k,
          sensitive.test(k) || mask.includes(v) ? '••••••' : v,
        ]),
      ),
    },
    null,
    2,
  );
}
function toHeaders(raw: string) {
  const headers: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/).filter((l) => l.trim())) {
    const idx = line.indexOf(':');
    if (idx < 1)
      throw new Error(
        tr(
          '每行请填写一个「名称: 值」请求头。',
          'Enter one header per line in the form Name: Value.',
        ),
      );
    const key = line.slice(0, idx).trim();
    if (Object.hasOwn(headers, key) || key === '__proto__')
      throw new Error(tr('请求头重复或不可用', 'Duplicate or unsupported header'));
    headers[key] = line.slice(idx + 1).trim();
  }
  return headers;
}
export function Debug({
  ops,
  op,
  choose,
  demo,
  sample,
}: {
  ops: Operation[];
  op: Operation;
  choose: (s: string) => void;
  demo?: boolean;
  sample?: CurlSample;
}) {
  const [form, setForm] = useState(() => sample?.fields ?? defaults(op, demo));
  const [manual, setManual] = useState(false);
  const [method, setMethod] = useState<Method>('GET');
  const [route, setRoute] = useState('/');
  const [rawBody, setRawBody] = useState('');
  const [root, setRoot] = useState(sample?.base ?? '');
  const [mode, setMode] = useState<Mode>('direct');
  const [config, setConfig] = useState<Config>();
  const [auth, setAuth] = useState(op.bearer ? 'bearer' : op.apiKey ? 'key' : 'none');
  const [keyName, setKeyName] = useState(op.apiKey ?? 'X-API-Key');
  const [token, setToken] = useState('');
  const [extra, setExtra] = useState('');
  const [working, busy] = useState(false);
  const [review, confirm] = useState<Job>();
  const [pane, tab] = useState<Pane>('请求预览');
  const [result, show] = useState<Reply>();
  const [proposal, inspect] = useState('');
  const [error, fail] = useState('');
  const controller = useRef<AbortController | null>(null);
  const policy = manual ? null : access(op).mode;
  const activeMethod = manual ? method : op.method;
  const path = manual ? route : op.path;
  const address =
    mode === 'relay'
      ? (config?.upstream ?? '')
      : mode === 'sandbox'
        ? location.origin + '/__demo'
        : root.trim();
  const canBody = manual ? method !== 'GET' : !!op.body;
  const body = manual ? rawBody : (form.body ?? '');
  const content =
    pane === '请求预览'
      ? proposal
      : pane === '响应头'
        ? JSON.stringify(result?.headers ?? {}, null, 2)
        : pretty(result?.text ?? '');
  const userEdited = useRef(false);
  useEffect(() => {
    let mounted = true;
    if (location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname)) {
      fetch('/__tf/config', {
        headers: { 'X-ToolForge': 'studio' },
        credentials: 'omit',
        redirect: 'error',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((c) => {
          if (!mounted || !c?.session) return;
          setConfig(c);
          if (!userEdited.current && !sample)
            setMode(demo ? 'sandbox' : c.upstream ? 'relay' : 'direct');
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
      controller.current?.abort();
    };
  }, [demo, sample]);
  function clear() {
    fail('');
    show(undefined);
    inspect('');
    tab('请求预览');
    userEdited.current = true;
  }
  function credentials() {
    setToken('');
    setExtra('');
  }
  function changeMode(next: Mode) {
    setMode(next);
    credentials();
    clear();
  }
  function selectOp(next: Operation) {
    if ((op.apiKey ?? '') !== (next.apiKey ?? '') || op.bearer !== next.bearer) {
      credentials();
      setAuth(next.bearer ? 'bearer' : next.apiKey ? 'key' : 'none');
      setKeyName(next.apiKey ?? 'X-API-Key');
    }
    setForm(defaults(next, demo));
    choose(next.id);
    clear();
  }
  function toggleManual(v: boolean) {
    if (manual === v) return;
    setManual(v);
    credentials();
    setAuth(v ? 'none' : op.bearer ? 'bearer' : op.apiKey ? 'key' : 'none');
    setKeyName(op.apiKey ?? 'X-API-Key');
    clear();
    if (v && mode === 'sandbox') setMode(config?.upstream ? 'relay' : 'direct');
  }
  function changeBody(v: string) {
    if (manual) setRawBody(v);
    else setForm({ ...form, body: v });
    clear();
  }
  function assemble(live: boolean) {
    if (policy === 'deny' || (live && policy === 'preview'))
      throw new Error(tr('权限策略已限制此操作。', 'Your policy blocks this operation.'));
    let request: Preview;
    if (manual) {
      if (!/^\/(?!\/)/.test(route) || route.includes('#'))
        throw new Error(
          tr(
            '请填写以 / 开头的请求路径，可包含查询参数。',
            'Enter a path starting with /. Query parameters are optional.',
          ),
        );
      request = { method, path: route, headers: {}, bearer: auth === 'bearer' };
      if (canBody && body.trim()) {
        try {
          request.body = JSON.parse(body);
        } catch {
          throw new Error(tr('请求体不是有效 JSON。', 'The request body must be valid JSON.'));
        }
        request.headers['Content-Type'] = 'application/json';
      }
    } else request = parseValues(op, form).request;
    const headers = toHeaders(extra);
    const mask: string[] = [];
    for (const k of Object.keys(headers))
      if (Object.hasOwn(request.headers, k))
        throw new Error(tr('请勿重复添加请求头 ', 'Duplicate header ') + k);
    Object.assign(request.headers, headers);
    for (const [name, value] of Object.entries(request.headers)) {
      if (sensitive.test(name)) mask.push(value);
    }
    if (!manual && live && ((op.bearer && auth !== 'bearer') || (op.apiKey && auth !== 'key')))
      throw new Error(
        tr('请按接口定义选择鉴权方式。', 'Use the authentication method defined by the API.'),
      );
    if (auth !== 'none') {
      const key = auth === 'bearer' ? 'Authorization' : keyName.trim();
      if (!key || key === '__proto__' || Object.hasOwn(request.headers, key))
        throw new Error(tr('请检查鉴权请求头名称。', 'Check the authentication header name.'));
      if (live && !token.trim())
        throw new Error(tr('请先填写鉴权凭据。', 'Enter credentials first.'));
      const secret = token.trim() || '******';
      const value = auth === 'bearer' ? 'Bearer ' + secret : secret;
      request.headers[key] = value;
      mask.push(value, secret);
    }
    requestHeaders(request.headers);
    const detail = summary(request, mask, address ? destination(address, request.path) : undefined);
    inspect(detail);
    tab('请求预览');
    show(undefined);
    fail('');
    if (!live) return;
    if (!address) throw new Error(tr('请先填写 API 基础地址。', 'Enter the API base URL first.'));
    const url = destination(address, request.path);
    const job = { root: baseURL(address), url, request, relay: mode === 'relay', mask };
    if (activeMethod === 'GET' && policy !== 'confirm') void send(job);
    else confirm(job);
  }
  function prepare(live = false) {
    try {
      assemble(live);
    } catch (e) {
      fail(err(e));
    }
  }
  async function send(job: Job) {
    if (controller.current) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    busy(true);
    confirm(undefined);
    fail('');
    try {
      let reply: Reply;
      if (job.relay) {
        const r = await fetch('/__tf/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-ToolForge': config!.session },
          credentials: 'omit',
          redirect: 'error',
          body: JSON.stringify({ request: job.request, confirmed: true, target: job.root }),
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(17500)]),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error ?? tr('本机转发失败', 'Local relay failed'));
        reply = data;
      } else reply = await exchange(job.root, job.request, ctrl.signal);
      const sanitized = {
        ...reply,
        text: maskText(reply.text, job.mask),
        headers: Object.fromEntries(
          Object.entries(reply.headers).map(([k, v]) => [k, maskText(v, job.mask)]),
        ),
      };
      show(sanitized);
      tab('响应体');
    } catch (e) {
      const reason = ctrl.signal.aborted
        ? tr('已停止等待响应。', 'Stopped waiting for a response.')
        : (e as Error).name === 'TimeoutError'
          ? tr('请求超时。', 'Request timed out.')
          : /fetch failed|failed to fetch|NetworkError|load failed/i.test(err(e))
            ? tr(
                '连接失败或浏览器无法读取响应。请检查地址、证书和 CORS。跨域受限时可用本机转发。',
                'Cannot read the response. Check the URL, certificate and CORS settings, or try the local relay.',
              )
            : err(e);
      fail(
        reason +
          (job.request.method === 'GET'
            ? ''
            : tr(
                ' 写入可能已经完成，请核查后再决定是否重试。',
                ' The write might have succeeded. Check before retrying.',
              )),
      );
    } finally {
      busy(false);
      controller.current = null;
    }
  }
  const copyText = content;
  return (
    <div className="debug">
      <div className="panel requestbar">
        <div className="switch">
          <button
            disabled={working}
            className={manual ? '' : 'active'}
            onClick={() => toggleManual(false)}
          >
            {tr('项目接口', 'Project API')}
          </button>
          <button
            disabled={working}
            className={manual ? 'active' : ''}
            onClick={() => toggleManual(true)}
          >
            {tr('手动请求', 'Manual')}
          </button>
        </div>
        {manual ? (
          <div className="rawroute">
            <select
              disabled={working}
              aria-label={tr('请求方法', 'HTTP method')}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value as Method);
                clear();
              }}
            >
              {methods.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <input
              disabled={working}
              aria-label={tr('请求路径', 'Path')}
              value={route}
              placeholder="/v1/items?limit=5"
              onChange={(e) => {
                setRoute(e.target.value);
                clear();
              }}
            />
          </div>
        ) : (
          <div className="op-picker">
            <span className={'get method ' + op.method}>{op.method}</span>
            <code>{path}</code>
            <span className="dim">{op.id}</span>
            <IconChevronDown size={15} />
            <select
              disabled={working}
              aria-label={tr('请求接口', 'Endpoint')}
              value={op.id}
              onChange={(e) => selectOp(ops.find((o) => o.id === e.target.value)!)}
            >
              {ops.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.method}　{o.path} · {o.id}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="sendbar">
          <button className="btn" disabled={working || policy === 'deny'} onClick={() => prepare()}>
            <IconEye />
            {tr('预览请求', 'Preview')}
          </button>
          {working ? (
            <button className="btn" onClick={() => controller.current?.abort()}>
              <IconX />
              {tr('取消等待', 'Stop waiting')}
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={policy === 'deny' || policy === 'preview'}
              onClick={() => prepare(true)}
            >
              <IconSend />
              {tr('发送请求', 'Send request')}
            </button>
          )}
        </div>
      </div>
      {(policy === 'deny' || policy === 'preview') && (
        <p className="notice">
          <IconLock />
          {policy === 'deny'
            ? tr('此接口已禁用', 'This endpoint is disabled')
            : tr('此接口仅允许预览', 'This endpoint is limited to previews')}
          {tr('，可在「权限管理」中修改。', '. Change this in Permissions.')}
        </p>
      )}
      <div className="split secondary debug-grid">
        <section className="panel">
          <div className="panelhead">
            <h2>{tr('请求配置', 'Request settings')}</h2>
            <button
              className="icon"
              title={tr('重置请求参数', 'Reset request')}
              aria-label={tr('重置请求参数', 'Reset request')}
              disabled={working}
              onClick={() => {
                setForm(defaults(op, demo));
                setRawBody('');
                credentials();
                clear();
              }}
            >
              <IconRefresh />
            </button>
          </div>
          <fieldset disabled={working} className="body setup">
            <div className="address-field">
              <span className="connect-label">
                <label htmlFor="api-base">{tr('API 基础地址', 'API base URL')}</label>
                {config && (
                  <select
                    aria-label={tr('连接方式', 'Connection')}
                    value={mode}
                    onChange={(e) => changeMode(e.target.value as Mode)}
                  >
                    {demo && (
                      <option value="sandbox">{tr('本地演示 API', 'Local demo API')}</option>
                    )}
                    <option value="direct">{tr('浏览器直连', 'Direct')}</option>
                    {config.upstream && (
                      <option value="relay">{tr('本机转发', 'Local relay')}</option>
                    )}
                  </select>
                )}
              </span>
              <div className="urlfield">
                <IconWorld size={17} />
                <input
                  id="api-base"
                  aria-label={tr('API 基础地址', 'API base URL')}
                  type="url"
                  spellCheck={false}
                  autoComplete="off"
                  value={mode === 'direct' ? root : address}
                  readOnly={mode !== 'direct'}
                  placeholder="https://api.example.com/v1"
                  onChange={(e) => {
                    setRoot(e.target.value);
                    credentials();
                    clear();
                  }}
                />
              </div>
            </div>
            {mode === 'sandbox' && (
              <span className="note">
                {tr(
                  '仅操作本机演示库存，重启服务后恢复。',
                  'Only affects demo inventory. Restart the server to reset it.',
                )}
              </span>
            )}
            <div className="auth">
              <label>
                {tr('鉴权方式', 'Authentication')}
                <select
                  aria-label={tr('鉴权方式', 'Authentication')}
                  value={auth}
                  onChange={(e) => {
                    setAuth(e.target.value);
                    setToken('');
                    clear();
                  }}
                >
                  <option value="none">{tr('无需鉴权', 'None')}</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="key">API Key</option>
                </select>
              </label>
              {auth === 'key' && (
                <label>
                  {tr('请求头名称', 'Header name')}
                  <input
                    value={keyName}
                    readOnly={!manual && !!op.apiKey}
                    onChange={(e) => {
                      setKeyName(e.target.value);
                      setToken('');
                      clear();
                    }}
                  />
                </label>
              )}
              {auth !== 'none' && (
                <label>
                  {tr('凭据', 'Credential')}
                  <input
                    autoComplete="off"
                    type="password"
                    aria-label={tr('凭据', 'Credential')}
                    placeholder={tr('仅本页使用', 'For this page only')}
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value);
                      clear();
                    }}
                  />
                </label>
              )}
              {auth === 'none' && (
                <span className="note flex">
                  <IconLock size={15} />
                  {tr('凭据不会写入项目', 'Credentials stay out of the project')}
                </span>
              )}
            </div>
            {!manual && op.params.length > 0 && (
              <div className="debug-fields">
                {op.params.map((p) => (
                  <label key={p.key}>
                    <span>
                      {p.name} {p.required && <em>*</em>}{' '}
                      <small className="dim">{p.location}</small>
                    </span>
                    <input
                      autoComplete="off"
                      aria-label={p.name}
                      value={form[p.key] ?? ''}
                      placeholder={p.choices?.join(' / ') || p.type}
                      onChange={(e) => {
                        setForm({ ...form, [p.key]: e.target.value });
                        clear();
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            {canBody && (
              <div className="address-field">
                <span className="connect-label">
                  <label className="body-caption" htmlFor="json-body">
                    {tr('请求体', 'Request body')} <small className="dim">JSON</small>{' '}
                    {!manual && op.body?.required && <em>*</em>}
                  </label>
                  {!manual && op.body && !body.trim() && (
                    <button
                      className="link"
                      onClick={() =>
                        changeBody(JSON.stringify(bodySample(op.body!.schema), null, 2))
                      }
                    >
                      {tr('填入示例', 'Use example')}
                    </button>
                  )}
                  <button
                    className="link"
                    onClick={() => {
                      try {
                        changeBody(JSON.stringify(JSON.parse(body || '{}'), null, 2));
                      } catch {
                        fail(tr('请先修正 JSON 格式。', 'Fix the JSON syntax first.'));
                      }
                    }}
                  >
                    {tr('格式化', 'Format')}
                  </button>
                </span>
                <textarea
                  id="json-body"
                  aria-label={tr('JSON 请求体', 'JSON body')}
                  spellCheck={false}
                  value={body}
                  placeholder={
                    !manual && op.body ? JSON.stringify(bodySample(op.body.schema), null, 2) : '{ }'
                  }
                  onChange={(e) => changeBody(e.target.value)}
                />
              </div>
            )}
            <details>
              <summary>
                {tr('自定义请求头', 'Custom headers')} {extra.trim() ? tr('· 已配置', '· Set') : ''}
              </summary>
              <textarea
                spellCheck={false}
                aria-label={tr('自定义请求头', 'Custom headers')}
                value={extra}
                onChange={(e) => {
                  setExtra(e.target.value);
                  clear();
                }}
                placeholder={tr(
                  '每行一个请求头，例如\nX-Tenant-Id: T01',
                  'One header per line\nX-Tenant-Id: T01',
                )}
              />
            </details>
          </fieldset>
        </section>
        <section className="panel viewer feedback" aria-live="polite">
          <div className="panelhead">
            <h2>{tr('调试结果', 'Response')}</h2>
            {result && (
              <div className="response-status">
                <span className={'httpcode ' + (result.status >= 400 ? 'bad' : '')}>
                  {result.status} {result.statusText}
                </span>
                <span>
                  <IconClock size={14} />
                  {result.duration} ms
                </span>
                <span>{result.bytes.toLocaleString()} B</span>
              </div>
            )}
            {content && <Copy value={copyText} />}
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="tabs">
            {(['响应体', '响应头', '请求预览'] as const).map((t) => (
              <button
                key={t}
                className={pane === t ? 'active' : ''}
                disabled={t !== '请求预览' && !result}
                onClick={() => tab(t)}
              >
                {tr(t, { 响应体: 'Body', 响应头: 'Headers', 请求预览: 'Request' }[t])}
              </button>
            ))}
          </div>
          {working ? (
            <div className="empty">
              <IconPlugConnected size={32} />
              {tr('正在等待响应…', 'Waiting for a response…')}
            </div>
          ) : content ? (
            <Code text={content.slice(0, 40000)} />
          ) : (
            <div className="empty">
              {result ? (
                <>
                  <IconDatabase size={30} />
                  {tr('服务端未返回正文', 'Empty response body')}
                </>
              ) : (
                <>
                  <IconTerminal2 size={33} />
                  {tr(
                    '预览请求，或发送后查看响应',
                    'Preview a request or send it to inspect the response',
                  )}
                </>
              )}
            </div>
          )}
          <div className="previewfoot">
            {content.length > 40000
              ? tr(
                  '仅显示前 40,000 个字符，复制可获取全文。',
                  'Showing the first 40,000 characters. Copy for the full response.',
                )
              : result
                ? tr('已收到 HTTP 响应', 'HTTP response received')
                : proposal
                  ? tr('请求预览 · 鉴权字段已隐藏', 'Request preview · Credentials hidden')
                  : tr(
                      '预览不联网，发送请求会访问目标服务。',
                      'Preview runs offline. Send contacts the target service.',
                    )}
          </div>
          <details className="cors">
            <summary>
              {tr('如何调试未开放跨域访问的 API？', 'How can I test an API without CORS?')}
            </summary>
            <p>
              {tr(
                '在项目目录执行下方命令，将示例地址替换成可信 API 根地址。打开终端显示的本机页面，然后选择「本机转发」。',
                'Run this command in the project folder with your trusted API base URL. Open the local page shown in the terminal and choose Local relay.',
              )}
            </p>
            <code>node dist/toolforge.cjs ui --upstream https://api.example.com/v1</code>
          </details>
        </section>
      </div>
      {review && (
        <Modal
          title={
            review.request.method === 'DELETE'
              ? tr('确认删除', 'Confirm deletion')
              : review.request.method === 'GET'
                ? tr('确认查询', 'Confirm read')
                : tr('确认写入', 'Confirm write')
          }
          close={() => confirm(undefined)}
        >
          <div className="body approval">
            <p className="notice">
              <IconAlertTriangle />
              {review.request.method === 'GET'
                ? tr('此查询需要确认后发送。', 'This read needs your approval.')
                : tr(
                    '此操作会向下方地址发送一次真实请求，可能修改数据。',
                    'This request may change data on the server.',
                  )}
            </p>
            <p className="target-url">
              <b>{review.request.method}</b> {review.url}
            </p>
            <Code text={summary(review.request, review.mask).slice(0, 40000)} />
            {proposal.length > 40000 && (
              <p>
                {tr(
                  '预览较长，请在发送前返回编辑区核对完整请求。',
                  'Preview truncated. Review the entire request in the editor before sending.',
                )}
              </p>
            )}
          </div>
          <div className="actions">
            <button className="btn" onClick={() => confirm(undefined)}>
              {tr('取消', 'Cancel')}
            </button>
            <button
              className={'btn ' + (review.request.method === 'DELETE' ? 'destructive' : 'primary')}
              onClick={() => send(review)}
            >
              {tr('确认发送', 'Confirm')} {review.request.method}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
