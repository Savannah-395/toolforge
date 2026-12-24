export type Language = 'zh' | 'en';
function initial(): Language {
  const requested = new URLSearchParams(location.search).get('lang');
  if (requested === 'zh' || requested === 'en') return requested;
  try {
    const saved = localStorage.getItem('tf-language');
    if (saved === 'zh' || saved === 'en') return saved;
    if (localStorage.getItem('tf-projects-v1')) return 'zh';
  } catch {
    /* Storage can be disabled for local HTML. */
  }
  return /^zh/i.test(navigator.language) ? 'zh' : 'en';
}

export let language = initial();
export const tr = (zh: string, en: string) => (language === 'zh' ? zh : en);
export function setLanguage(next: Language) {
  language = next;
  try {
    localStorage.setItem('tf-language', next);
  } catch {
    /* Current session only. */
  }
}

// Parser diagnostics use English in the CLI. Keep Studio's original Chinese messages.
const curlMessages = new Map<string, string>([
  ['Paste a single command starting with curl.', '请粘贴一条以 curl 开头的命令。'],
  ['Incomplete cURL command.', 'cURL 末尾缺少内容。'],
  [
    'Shell variables, command substitution and scripts are unsupported.',
    '不支持 Shell 变量、命令替换或脚本。',
  ],
  ['Paste one command without pipes or redirects.', '只允许单条 cURL 命令，不支持管道或重定向。'],
  ['Unclosed quote in cURL command.', 'cURL 引号未闭合。'],
  ['Too many nested JSON levels.', 'JSON 嵌套太深。'],
  ['Missing argument or external file reference.', 'cURL 参数缺失或引用了外部文件。'],
  ['Specify just one HTTP method.', '请只指定一种请求方法。'],
  ['Unsupported HTTP method.', '不支持该 HTTP 方法。'],
  ['Only one JSON body is supported.', '只支持一个 JSON 请求体。'],
  ['Only one URL is supported.', '只支持一个 URL。'],
  [
    'Unsupported cURL option. Keep the URL, -X, -H, -d or --json.',
    '不支持此 cURL 选项。请保留 URL、-X、-H、-d 或 --json。',
  ],
  ['Enter an absolute HTTP or HTTPS URL.', 'cURL 需要完整的 HTTP 或 HTTPS 地址。'],
  [
    'Use HTTP(S) without user information or a fragment.',
    '请使用不含用户信息和片段的 HTTP(S) URL。',
  ],
  ['Conflicting HTTP methods.', '请求方法冲突。'],
  ['Duplicate or invalid parameter.', '存在重复或无效参数，请拆分后导入。'],
  [
    'Move credentials out of the URL and parameters into authentication settings.',
    '请移除 URL 和普通参数中的凭据，改用鉴权栏。',
  ],
  ['Check the cURL headers.', '请检查 cURL 请求头。'],
  ['Only one authentication scheme is supported.', '只支持一种鉴权方式。'],
  ['Use a Bearer token or an API key header.', '请使用 Bearer 鉴权或 API Key 请求头。'],
  ['Send JSON with a method other than GET.', '请使用非 GET 请求和 JSON 请求体。'],
  ['cURL requires a valid JSON body.', 'cURL 请求体必须是合法 JSON。'],
]);
export function diagnostic(message: string) {
  return language === 'zh' ? (curlMessages.get(message) ?? message) : message;
}
