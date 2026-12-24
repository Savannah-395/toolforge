import { tr } from './locale.js';
import { useState, useMemo } from 'react';
import {
  IconArrowRight,
  IconShieldCheck,
  IconCheck,
  IconArrowUpRight,
  IconFile,
  IconDownload,
} from '@tabler/icons-react';
import {
  err,
  bytes,
  parseSource,
  demoSource,
  buildFiles,
  download,
  type Workspace,
} from './data.js';
import { checkName, example, preview, type Contract } from '../src/model.js';
import { compileText } from '../src/compiler.js';
import { isCurl } from '../src/curl.js';
import { changedRoute, type Policy } from '../src/policy.js';
import { changes } from '../src/diff.js';
import { layout } from '../src/templates.js';
import { Code, Copy, Drop, Empty, Modal } from './components.js';

export function Import({ onDone, close }: { onDone: (p: Workspace) => void; close: () => void }) {
  const [curlMode, setCurlMode] = useState(false);
  const [paste, setPaste] = useState(false),
    [text, setText] = useState(''),
    [error, setError] = useState(''),
    [filename, setFile] = useState('openapi.yaml');
  const [info, setInfo] = useState<ReturnType<typeof parseSource>>(),
    [name, setName] = useState('');
  function parse(value: string) {
    try {
      if (curlMode && !isCurl(value))
        throw new Error(
          tr('请粘贴以 curl 开头的单条命令。', 'Paste one command starting with curl.'),
        );
      const data = parseSource(value);
      setText(value);
      setInfo(data);
      setError('');
      setName(data.name);
    } catch (e) {
      setError(err(e));
    }
  }
  function save() {
    try {
      checkName(name);
      if (!info) return;
      onDone({
        name,
        key: crypto.randomUUID(),
        source: info.curl?.source ?? text,
        fromCurl: !!info.curl,
        sample: info.curl?.sample,
        filename: info.curl ? 'curl.openapi.json' : filename,
        rules: tr(
          '# 业务规则\n\n- 缺少必要信息时，先向用户确认。\n',
          '# Business rules\n\n- Ask the user for missing required inputs.\n',
        ),
        selected: info.contract.operations.map((op) => op.id),
      });
    } catch (e) {
      setError(err(e));
    }
  }
  return (
    <Modal title={tr('导入 API', 'Import API')} close={close}>
      <div className="body">
        {info ? (
          <>
            <div className="notice">
              <IconCheck />
              {info.format} · {info.title} · {info.contract.operations.length}{' '}
              {tr('个可用接口', 'available')}
              {info.skipped.length > 0
                ? tr(' · 跳过 ', ' · Skipped ') + info.skipped.length + tr(' 个', ' ')
                : ''}
            </div>
            {info.curl && (
              <div className="curl-review">
                <span className={'get method ' + info.curl.method}>{info.curl.method}</span>
                <code>
                  {info.curl.sample.base}
                  {info.curl.path}
                </code>
                <small>
                  {tr(
                    '路径将保留在项目中。调试参数只保留到刷新页面，鉴权凭据需重新输入。',
                    'The project keeps the path. Sample values last until refresh. Enter credentials separately.',
                  )}
                </small>
              </div>
            )}
            <label>
              {tr('工具包名称', 'Bundle name')}
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <p className="note">
              {tr(
                '用小写英文开头，可加数字和连字符。此名称也会用作 Skill 目录名。',
                'Use lowercase letters, digits and hyphens. Start with a letter. This also names the Skill folder.',
              )}
            </p>
            {info.skipped.length > 0 && (
              <details>
                <summary>{tr('查看跳过的接口', 'Show skipped endpoints')}</summary>
                <pre className="skip">{info.skipped.join('\n')}</pre>
              </details>
            )}
          </>
        ) : (
          <>
            <div className="switch">
              <button
                className={!paste ? 'active' : ''}
                onClick={() => {
                  setPaste(false);
                  setCurlMode(false);
                  setText('');
                  setError('');
                }}
              >
                {tr('本地文件', 'Local file')}
              </button>
              <button
                className={paste && !curlMode ? 'active' : ''}
                onClick={() => {
                  setPaste(true);
                  setCurlMode(false);
                  setText('');
                  setError('');
                }}
              >
                {tr('粘贴内容', 'Paste spec')}
              </button>
              <button
                className={curlMode ? 'active' : ''}
                onClick={() => {
                  setPaste(true);
                  setCurlMode(true);
                  setText('');
                  setError('');
                }}
              >
                cURL
              </button>
            </div>
            {paste ? (
              <textarea
                aria-label={
                  curlMode ? tr('cURL 命令', 'cURL command') : tr('粘贴内容', 'Paste spec')
                }
                spellCheck={false}
                autoComplete="off"
                autoFocus
                className="paste"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  curlMode
                    ? `curl 'https://api.example.com/orders' --json '{"quantity":2}'`
                    : tr(
                        '粘贴 OpenAPI 3.0、3.1 或 Swagger 2.0 的 JSON / YAML',
                        'Paste OpenAPI 3.0, 3.1 or Swagger 2.0 as JSON or YAML',
                      )
                }
              />
            ) : (
              <Drop
                error={setError}
                load={async (file) => {
                  try {
                    setFile(file.name);
                    parse(await file.text());
                  } catch (e) {
                    setError(err(e));
                  }
                }}
              />
            )}
          </>
        )}
        {curlMode && !info && (
          <div className="curl-helper">
            <span>
              {tr(
                '支持 -X、-H、-d、--data-raw、--json',
                'Supports -X, -H, -d, --data-raw and --json',
              )}
            </span>
            <button
              className="link"
              onClick={() =>
                setText(
                  `curl 'https://api.example.com/stock?warehouse=WH01' \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-Tenant-Id: T01' \\\n  --data-raw '{"sku":"A001","quantity":25}'`,
                )
              }
            >
              {tr('填入示例', 'Use example')}
            </button>
          </div>
        )}
        <p className="note flex">
          <IconShieldCheck size={17} />
          {curlMode
            ? tr(
                '仅在本地解析，不会执行命令。请先移除敏感信息。',
                'Parsed locally without running the command. Remove sensitive data first.',
              )
            : tr(
                '在浏览器本地处理。请使用不含密钥的接口文档。',
                'Processed in this browser. Remove secrets before importing.',
              )}
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
      <div className="actions">
        <button
          className="btn"
          onClick={
            info
              ? () => {
                  setInfo(undefined);
                  setError('');
                }
              : close
          }
        >
          {info ? tr('返回', 'Back') : tr('取消', 'Cancel')}
        </button>
        {(paste || info) && (
          <button
            className="btn primary"
            disabled={!info && !text.trim()}
            onClick={
              info
                ? save
                : () => {
                    setFile(text.trim().startsWith('{') ? 'openapi.json' : 'openapi.yaml');
                    parse(text);
                  }
            }
          >
            {info ? tr('添加到工作区', 'Add to workspace') : tr('解析接口', 'Parse API')}
            <IconArrowRight />
          </button>
        )}
      </div>
    </Modal>
  );
}

export function Upgrade({
  current,
  project,
  replace,
}: {
  current: Contract;
  project: Workspace;
  replace: (p: Workspace) => void;
}) {
  const [error, setError] = useState('');
  const [report, setReport] = useState<{
    workspace?: Workspace;
    findings: ReturnType<typeof changes>;
    broken: string[];
    version: string;
  }>();
  const [ask, setAsk] = useState(false);
  function compare(source: string, filename: string) {
    setReport(undefined);
    setError('');
    try {
      const next = compileText(source, project.name, undefined, true, true);
      const before = new Set(project.selected);
      const old = parseSource(project.source).contract.operations;
      const pending = next.contract.operations
        .filter(
          (o) =>
            o.method !== 'GET' &&
            (project.pending?.includes(o.id) ||
              changedRoute(
                old.find((a) => a.id === o.id),
                o,
              )),
        )
        .map((o) => o.id);
      const policy: Policy = {};
      for (const o of next.contract.operations) {
        const saved = project.policy?.[o.id];
        if (pending.includes(o.id)) policy[o.id] = { ...saved, mode: 'deny' };
        else if (saved) policy[o.id] = saved;
      }
      const selected = next.contract.operations.filter((o) => before.has(o.id));
      const missing = next.skipped.filter((s) => /^(GET|POST|PUT|DELETE|PATCH) /.test(s));
      if (missing.length)
        throw new Error(
          tr('新版包含无法解析的接口：', 'Unsupported endpoints in the new version — ') +
            missing.join('、'),
        );
      const projected = { ...next.contract, operations: selected };
      const findings = changes(current, projected);
      const known = new Set(old.map((o) => o.id));
      for (const op of next.contract.operations)
        if (!known.has(op.id))
          findings.push({
            operation: op.id,
            kind: pending.includes(op.id) ? 'review' : 'added',
            detail: pending.includes(op.id)
              ? tr('新增写接口，需在权限管理中审核', 'New write. Review in Permissions.')
              : tr('新增接口，默认不勾选', 'New endpoint, unselected by default'),
          });
      const broken = current.operations.flatMap((o) => {
        try {
          const match = selected.find((s) => s.id === o.id);
          if (!match) throw new Error(tr('新版已移除此接口', 'Endpoint removed'));
          const row = example(o);
          if (JSON.stringify(preview(match, row.input)) !== JSON.stringify(row.expected))
            throw new Error(tr('组装的请求有变化', 'Request changed'));
          return [];
        } catch (e) {
          return [o.id + ' · ' + err(e)];
        }
      });
      setReport({
        version: projected.version,
        findings,
        broken,
        workspace: next.contract.operations.length
          ? {
              ...project,
              demo: false,
              source: next.curl?.source ?? source,
              filename: next.curl ? 'curl.openapi.json' : filename,
              fromCurl: !!next.curl,
              sample: next.curl?.sample,
              policy,
              pending,
              selected: selected.filter((o) => !pending.includes(o.id)).map((o) => o.id),
            }
          : undefined,
      });
    } catch (e) {
      setError(err(e));
    }
  }
  return (
    <div className="split secondary">
      <section className="panel">
        <div className="panelhead">
          <h2>{tr('选择新版规范', 'Choose new specification')}</h2>
        </div>
        <div className="body">
          <p className="note">
            {tr('当前版本', 'Current version ')}　{project.filename} · v{current.version}
          </p>
          <Drop
            error={setError}
            load={async (f) => {
              try {
                compare(await f.text(), f.name);
              } catch (e) {
                setError(err(e));
              }
            }}
          />
          {project.demo && (
            <button className="btn" onClick={() => compare(demoSource(true), 'inventory-v2.yaml')}>
              {tr('与示例 v2.0.0 对比', 'Compare with sample v2.0.0')}
              <IconArrowRight />
            </button>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </section>
      <div className="panel">
        <div className="panelhead">
          <h2>{tr('兼容性报告', 'Compatibility report')}</h2>
        </div>
        {!report ? (
          <Empty
            text={tr(
              '选择新版文件，检查已选接口和旧用例。',
              'Choose a file to check selected endpoints and existing examples.',
            )}
          />
        ) : (
          <div className="body report">
            <h3>
              {current.version} → {report.version}
            </h3>
            <p className="note">
              {tr('已选接口', 'Selected')} {current.operations.length} {tr('个 ·', 'endpoints ·')}{' '}
              {report.broken.length}{' '}
              {tr(
                '个旧用例需要调整',
                report.broken.length === 1 ? 'example needs changes' : 'examples need changes',
              )}
            </p>
            {report.findings.map((f, i) => (
              <div className={'finding ' + f.kind} key={i}>
                <b>{f.operation}</b>
                <span>
                  {f.detail
                    .replace(' is now required', tr(' 变为必填', ' is now required'))
                    .replace(
                      'operation removed or renamed',
                      tr('接口删除或更名', 'Operation removed or renamed'),
                    )}
                </span>
              </div>
            ))}
            {report.broken.map((x) => (
              <div className="error" key={x}>
                {x.replace(
                  'Missing required argument',
                  tr('缺少必填参数', 'Missing required argument'),
                )}
              </div>
            ))}
            {!report.findings.length && !report.broken.length && (
              <p className="notice">
                {tr('未发现影响已选接口的变化。', 'No changes affect selected endpoints.')}
              </p>
            )}
            <button className="btn" disabled={!report.workspace} onClick={() => setAsk(true)}>
              {tr('将新版另存为项目', 'Save as new project')}
              <IconArrowUpRight />
            </button>
          </div>
        )}
      </div>
      {ask && report?.workspace && (
        <Modal title={tr('另存新版', 'Save new version')} close={() => setAsk(false)}>
          <div className="body">
            <p>
              {tr(
                '保留当前项目，将业务规则和匹配的权限带入新项目。新增或变更路径、方法的写接口需重新审核。',
                'Keep this project and copy its rules and matching permissions into a new one. Review new writes or changes to their paths or methods.',
              )}
            </p>
          </div>
          <div className="actions">
            <button className="btn" onClick={() => setAsk(false)}>
              {tr('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              onClick={() => replace({ ...report.workspace!, key: crypto.randomUUID() })}
            >
              {tr('创建新项目', 'Create project')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Files({ contract, rules }: { contract: Contract; rules: string }) {
  const files = useMemo(() => buildFiles(contract, rules), [contract, rules]);
  const [path, select] = useState(layout(contract.name).skill + '/SKILL.md');
  const text = files[path];
  return (
    <div className="split secondary files">
      <div className="panel">
        <div className="panelhead">
          <h2>{tr('工具包内容', 'Bundle contents')}</h2>
          <span className="dim">
            {Object.keys(files).length} {tr('个文件', 'files')}
          </span>
        </div>
        <div className="filelist">
          {Object.keys(files).map((file) => (
            <button
              key={file}
              className={file === path ? 'active' : ''}
              onClick={() => select(file)}
            >
              <IconFile size={17} />
              <span>{file}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="panel viewer">
        <div className="panelhead">
          <h2>{path.split('/').at(-1)}</h2>
          <span className="grow" />
          <Copy value={text} />
          <button
            className="icon"
            title={tr('下载此文件', 'Download file')}
            aria-label={tr('下载此文件', 'Download file')}
            onClick={() => download(new Blob([text]), path.split('/').at(-1)!)}
          >
            <IconDownload />
          </button>
        </div>
        {bytes(text) > 60000 ? (
          <Empty
            text={tr(
              '文件较大，请下载后查看。',
              'This file is large. Download it to view the contents.',
            )}
          />
        ) : (
          <Code text={text} />
        )}
        <div className="previewfoot">
          {bytes(text).toLocaleString()}{' '}
          {tr(
            '字节 · 下载完整包时自动添加校验清单',
            'bytes · Includes a checksum manifest in the ZIP',
          )}
        </div>
      </div>
    </div>
  );
}
