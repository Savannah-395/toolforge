import { version as toolforgeVersion } from '../package.json';
import { tr, language, setLanguage } from './locale.js';
import { useState, useEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  IconPlugConnected,
  IconLanguage,
  IconLayoutDashboard,
  IconShieldCheck,
  IconApi,
  IconTerminal2,
  IconGitCompare,
  IconFolder,
  IconBook2,
  IconAdjustmentsHorizontal,
  IconChevronRight,
  IconLayoutSidebar,
  IconSun,
  IconMoon,
  IconHelpCircle,
  IconChevronDown,
  IconCheck,
  IconUpload,
  IconSearch,
  IconDownload,
  IconX,
  IconStack3Filled,
  IconBox,
  IconArrowRight,
  IconSelector,
  IconMinus,
  IconPlus,
  IconSettings,
  IconCircleCheck,
  IconTrash,
  IconPackage,
  IconDeviceDesktop,
} from '@tabler/icons-react';
import {
  demoSource,
  defaultRules,
  readSaved,
  pack,
  download,
  parseSource,
  outputs,
  snippet,
  err,
  type Workspace,
  type Output,
} from './data.js';
import {
  Copy,
  Code,
  Modal,
  Pipeline,
  Empty,
  Preview,
  OutputTabs,
  TargetIcon,
} from './components.js';
import { Clients } from './clients.js';
import { Permissions } from './permissions.js';
import { access, scoped, targets } from '../src/policy.js';
import { Debug } from './debug.js';
import { Files, Import, Upgrade } from './pages.js';
import { checkName } from '../src/model.js';

const pagesForLanguage = () =>
  [
    [
      tr('构建工作台', 'Builder'),
      IconLayoutDashboard,
      tr(
        '选择 API 接口，生成 MCP Server、CLI 和 Agent Skill。',
        'Choose endpoints to generate an MCP server, a CLI and an Agent Skill.',
      ),
    ],
    [
      tr('接口目录', 'Endpoints'),
      IconApi,
      tr(
        '查看规范中的可用接口、参数与未支持的操作。',
        'Browse the operations, parameters and unsupported routes in your API.',
      ),
    ],
    [
      tr('请求调试', 'Request lab'),
      IconTerminal2,
      tr(
        '先预览请求，再向指定的 API 发送，查看真实响应。',
        'Preview a request or send it to your API and inspect the response.',
      ),
    ],
    [
      tr('版本对比', 'Compare versions'),
      IconGitCompare,
      tr(
        '用当前项目的调用示例，检查新版 API 是否兼容。',
        'Replay the current examples against an updated API.',
      ),
    ],
    [
      tr('输出文件', 'Output files'),
      IconFolder,
      tr(
        '查看即将打包的脚本、配置与使用说明。',
        'Inspect the scripts, configuration and docs in your bundle.',
      ),
    ],
    [
      tr('Skill 规则', 'Skill rules'),
      IconBook2,
      tr(
        '维护独立的业务规则，重新生成时保留手写内容。',
        'Keep your business rules when you regenerate the tools.',
      ),
    ],
    [
      tr('权限管理', 'Permissions'),
      IconShieldCheck,
      tr(
        '为每个接口选择可用的工具和执行方式。修改后请重新生成工具包。',
        'Choose which tools can use each endpoint. Rebuild the bundle to apply changes.',
      ),
    ],
    [
      tr('客户端接入', 'Connect a client'),
      IconPlugConnected,
      tr('为本地 Agent 客户端生成 MCP 配置。', 'Configure a local MCP server for your agent.'),
    ],
  ] as const;
type Dialog =
  'import' | 'source' | 'package' | 'code' | 'settings' | 'help' | 'projects' | 'delete' | null;
function readLocal(key: string) {
  try {
    return localStorage.getItem('tf-' + key);
  } catch {
    return null;
  }
}
function saveLocal(key: string, value: string) {
  try {
    localStorage.setItem('tf-' + key, value);
    return true;
  } catch {
    return false;
  }
}
function App() {
  const [lang, renderLanguage] = useState(language);
  const pages = pagesForLanguage();
  function changeLanguage() {
    const next = lang === 'zh' ? 'en' : 'zh';
    setLanguage(next);
    setAll((items) =>
      items.map((p) => (p.demo ? { ...p, source: demoSource(), rules: defaultRules(p.rules) } : p)),
    );
    renderLanguage(next);
    say('');
  }
  const [all, setAll] = useState(readSaved);
  const [active, setActive] = useState(() => readLocal('active') ?? '');
  const project = all.find((p) => p.key === active) ?? all[0];
  const parsed = useMemo(() => parseSource(project.source), [project.source]);
  const ops = useMemo(
    () =>
      parsed.contract.operations.map((op) => {
        const rule = project.pending?.includes(op.id)
          ? { mode: 'deny' as const }
          : project.policy?.[op.id];
        if (!rule) return op;
        try {
          return { ...op, access: access(op, rule) };
        } catch {
          return { ...op, access: access(op, { mode: 'deny' }) };
        }
      }),
    [parsed, project.policy, project.pending],
  );
  const selection = useMemo(() => new Set(project.selected), [project.selected]);
  const contract = useMemo(
    () => ({
      ...parsed.contract,
      name: project.name,
      operations: ops.filter((o) => selection.has(o.id)),
    }),
    [parsed, ops, selection, project.name],
  );
  const count = contract.operations.length;
  const [page, setPage] = useState(0),
    [dialog, open] = useState<Dialog>(null),
    [target, setTarget] = useState<Output>('MCP Server');
  const [focus, setFocus] = useState(''),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all');
  const [message, say] = useState(''),
    [warning, setWarning] = useState(''),
    [working, setWorking] = useState(false);
  const [name, setName] = useState(project.name);
  const [dark, setDark] = useState(() => readLocal('theme') !== 'light');
  const [collapse, setCollapse] = useState(false),
    [mobile, setMobile] = useState(false);
  const [remember, setRemember] = useState(() => {
    const choice = readLocal('remember');
    return choice === null ? location.protocol !== 'https:' : choice === 'yes';
  });
  const [isSaved, saved] = useState(true);
  const timer = useRef<number>(undefined);
  const searchField = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const lower = search.toLowerCase();
  const visible = ops.filter(
    (o) =>
      (filter === 'all' || (filter === 'checked') === selection.has(o.id)) &&
      [o.id, o.method, o.path, parsed.details[o.id]].join(' ').toLowerCase().includes(lower),
  );
  const current = ops.find((o) => o.id === focus) ?? contract.operations[0] ?? ops[0];
  const snippetText = useMemo(
    () => snippet(current, target, project.demo),
    [current, target, project.demo, lang],
  );
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = 'ToolForge Studio · ' + pages[page][0];
  }, [lang, page]);
  function notify(s: string) {
    say(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => say(''), 2700);
  }
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    saveLocal('theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    if (!remember) {
      try {
        localStorage.removeItem('tf-projects-v1');
        localStorage.removeItem('tf-active');
      } catch {}
      saved(false);
    } else
      saved(
        saveLocal('projects-v1', JSON.stringify(all.map(({ sample, ...project }) => project))) &&
          saveLocal('active', project.key),
      );
    saveLocal('remember', remember ? 'yes' : 'no');
  }, [all, remember, project.key]);
  useEffect(() => {
    setWarning('');
    setMobile(false);
    if (dialog === 'settings') setName(project.name);
  }, [dialog, project.key]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (dialog) return;
      if (e.key === 'Escape') setMobile(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (page > 1) setPage(0);
        requestAnimationFrame(() => searchField.current?.focus());
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [dialog, page]);
  function go(p: number) {
    say('');
    setPage(p);
    setMobile(false);
    setSearch('');
    setFilter('all');
    main.current?.scrollTo({ top: 0 });
    window.scrollTo(0, 0);
  }
  function update(delta: Partial<Workspace>) {
    setAll(all.map((p) => (p.key === project.key ? { ...project, ...delta } : p)));
  }
  function switchTo(key: string) {
    setActive(key);
    setFocus('');
    setTarget('MCP Server');
    open(null);
    go(0);
  }
  function create(p: Workspace) {
    setAll([...all, p]);
    switchTo(p.key);
    notify(tr('项目已添加', 'Project added'));
  }
  function toggle(keys: string[]) {
    if (keys.some((k) => project.pending?.includes(k))) {
      notify(tr('写接口需要先在「权限管理」中审核', 'Review new writes in Permissions first'));
      keys = keys.filter((k) => !project.pending?.includes(k));
    }
    const next = new Set(selection);
    if (keys.every((k) => next.has(k))) keys.forEach((k) => next.delete(k));
    else keys.forEach((k) => next.add(k));
    update({ selected: [...next] });
  }
  function settingsSave() {
    try {
      checkName(name);
      update({ name });
      open(null);
      notify(tr('设置已保存', 'Settings saved'));
    } catch {
      setWarning(
        tr(
          '请输入 1 到 63 位小写英文、数字或连字符，并以英文字母开头。',
          'Use 1–63 lowercase letters, digits or hyphens. Start with a letter.',
        ),
      );
    }
  }
  async function exportAll() {
    setWorking(true);
    try {
      const file = await pack(contract, project.rules);
      download(file, contract.name + '-toolforge.zip');
      notify(tr('工具包已生成，已请求浏览器下载', 'Bundle ready. Download requested.'));
      open(null);
    } catch (e) {
      setWarning(err(e));
    } finally {
      setWorking(false);
    }
  }
  const selectedVisible = visible.filter((op) => selection.has(op.id)).length;
  const allSelected =
    selectedVisible > 0 &&
    selectedVisible === visible.filter((o) => !project.pending?.includes(o.id)).length;
  const close = () => open(null);
  const buildButton = (
    <button
      className="btn primary"
      disabled={!count}
      title={
        !count ? tr('请先选择接口', 'Select an endpoint first') : tr('生成工具包', 'Build bundle')
      }
      onClick={() => open('package')}
    >
      <IconPackage />
      {tr('生成工具包', 'Build bundle')}
    </button>
  );
  const nav = (start: number, end: number) =>
    pages.slice(start, end).map(([label, Icon], i) => (
      <button
        key={label}
        aria-current={page === start + i ? 'page' : undefined}
        className={'navitem ' + (page === start + i ? 'active' : '')}
        onClick={() => go(start + i)}
      >
        <Icon />
        <span>{label}</span>
        {start + i === 1 && <small>{ops.length}</small>}
        {start + i === 6 && !!project.pending?.length && (
          <small className="pending-num">{project.pending.length}</small>
        )}
      </button>
    ));
  const list = (
    <section className={'panel endpoints ' + (page === 1 ? 'catalog' : '')}>
      <div className="panelhead">
        <h2>{tr('接口列表', 'Endpoints')}</h2>
        <span className="total">{ops.length}</span>
        <span className="grow" />
        <span className="sel">
          {tr('已选', 'Selected')} <b>{count}</b> / {ops.length}
        </span>
      </div>
      <div className="searchbar">
        <div className="search">
          <IconSearch size={16} />
          <input
            ref={searchField}
            aria-label={tr('搜索接口', 'Search endpoints')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr('搜索方法、路径或名称', 'Search method, path or name')}
          />
          {search ? (
            <button
              className="icon"
              aria-label={tr('清空搜索', 'Clear search')}
              onClick={() => setSearch('')}
            >
              <IconX />
            </button>
          ) : (
            <kbd>⌘ K</kbd>
          )}
        </div>
        <div className="filter">
          <IconAdjustmentsHorizontal size={17} />
          <span>
            {filter === 'all'
              ? tr('全部', 'All')
              : filter === 'checked'
                ? tr('已选', 'Selected')
                : tr('未选', 'Unselected')}
          </span>
          <IconChevronDown size={13} />
          <select
            aria-label={tr('筛选接口', 'Filter endpoints')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">{tr('全部', 'All')}</option>
            <option value="checked">{tr('已选', 'Selected')}</option>
            <option value="free">{tr('未选', 'Unselected')}</option>
          </select>
        </div>
      </div>
      <div className="listbody">
        <div className="tr thead">
          <button
            role="checkbox"
            aria-checked={allSelected ? true : selectedVisible ? 'mixed' : false}
            className={'cb ' + (selectedVisible ? 'checked' : '')}
            aria-label={tr('全选当前列表', 'Select all visible endpoints')}
            disabled={!visible.length}
            onClick={() => toggle(visible.map((o) => o.id))}
          >
            {allSelected ? <IconCheck /> : selectedVisible ? <IconMinus /> : null}
          </button>
          <span>{tr('请求路径', 'Path')}</span>
          <span>{tr('接口名称', 'Operation')}</span>
          {page === 1 && <span>{tr('参数数量', 'Params')}</span>}
          <span />
        </div>
        {visible.map((o) => (
          <div className={'tr row ' + (o === current ? 'point' : '')} key={o.id}>
            <button
              role="checkbox"
              aria-label={tr('选择 ', 'Select ') + o.id}
              aria-checked={selection.has(o.id)}
              className={'cb ' + (selection.has(o.id) ? 'checked' : '')}
              onClick={() => toggle([o.id])}
            >
              {selection.has(o.id) && <IconCheck />}
            </button>
            <button
              className="rowbody"
              onClick={() => {
                setFocus(o.id);
                if (page === 1) open('code');
              }}
              title={o.path + ' · ' + parsed.details[o.id]}
            >
              <span className="path">
                <span className={'get method ' + o.method}>{o.method}</span>
                <code>{o.path}</code>
              </span>
              <span className="rowname">
                {project.pending?.includes(o.id)
                  ? tr('待审核 · ', 'Review · ')
                  : access(o).mode === 'deny'
                    ? tr('禁用 · ', 'Disabled · ')
                    : ''}
                {parsed.details[o.id]}
              </span>
              {page === 1 && <span className="dim">{o.params.length + (o.body ? 1 : 0)}</span>}
              <IconChevronRight size={15} />
            </button>
          </div>
        ))}
        {!visible.length && (
          <Empty text={tr('没有符合条件的接口', 'No matching endpoints')}>
            <button
              className="btn small"
              onClick={() => {
                setSearch('');
                setFilter('all');
              }}
            >
              {tr('清除筛选', 'Clear filters')}
            </button>
          </Empty>
        )}
      </div>
      {page === 1 && parsed.skipped.length > 0 && (
        <details className="ignored">
          <summary>
            {tr('已跳过', 'Skipped')} {parsed.skipped.length}{' '}
            {tr('个不支持的操作', 'unsupported operations')}
          </summary>
          <pre className="skip">{parsed.skipped.join('\n')}</pre>
        </details>
      )}
    </section>
  );
  return (
    <div className={'app ' + (collapse ? 'collapsed ' : '') + (mobile ? 'opened' : '')}>
      {mobile && (
        <button
          className="scrim"
          aria-label={tr('关闭导航', 'Close navigation')}
          onClick={() => setMobile(false)}
        />
      )}
      <aside>
        <button className="brand" onClick={() => go(0)}>
          <IconStack3Filled size={33} />
          <span>ToolForge</span>
        </button>
        <button className="project" onClick={() => open('projects')}>
          <span className="projicon">
            <IconBox size={19} />
          </span>
          <span className="project-info">
            <b>{parsed.title}</b>
            <small>
              {project.demo ? tr('示例项目', 'Sample project') : tr('本地项目', 'Local project')}
            </small>
          </span>
          <IconSelector size={16} className="dim" />
        </button>
        <nav>
          <p>{tr('工作空间', 'Workspace')}</p>
          {nav(0, 4)}
          {nav(6, 7)}
          <p>{tr('工具包', 'Bundle')}</p>
          {nav(7, 8)}
          {nav(4, 6)}
        </nav>
        <div className="navbottom">
          <button className="navitem" onClick={() => open('help')}>
            <IconHelpCircle />
            <span>{tr('使用指南', 'Quick guide')}</span>
          </button>
          <button className="navitem" onClick={() => open('settings')}>
            <IconSettings />
            <span>{tr('项目设置', 'Project settings')}</span>
          </button>
          <div className="brandfoot">
            <IconDeviceDesktop size={17} />
            <span>
              {location.protocol === 'https:'
                ? tr('浏览器模式', 'Browser mode')
                : tr('本地模式', 'Local mode')}
            </span>
            <small>v{toolforgeVersion}</small>
          </div>
        </div>
      </aside>
      <main ref={main}>
        <header>
          <button
            className="icon toggle"
            title={tr('切换侧栏', 'Toggle sidebar')}
            aria-label={tr('切换侧栏', 'Toggle sidebar')}
            onClick={() =>
              matchMedia('(max-width: 850px)').matches ? setMobile(!mobile) : setCollapse(!collapse)
            }
          >
            <IconLayoutSidebar />
          </button>
          <i className="divide" />
          <button className="crumb" onClick={() => open('projects')}>
            {parsed.title}
          </button>
          <IconChevronRight size={14} className="dim" />
          <b>{pages[page][0]}</b>
          <span className="grow" />
          <button
            className={'saved ' + (isSaved ? '' : 'warn')}
            onClick={() => open('settings')}
            title={tr('本地存储设置', 'Storage settings')}
          >
            <span className="status-dot" />
            {isSaved
              ? tr('已保存到本地', 'Saved locally')
              : remember
                ? tr('本地空间不足', 'Storage full')
                : tr('仅本次会话', 'Session only')}
          </button>
          <i className="divide" />
          <button
            className="language"
            aria-label={tr('Switch to English', '切换到中文')}
            title={tr('Switch to English', '切换到中文')}
            onClick={changeLanguage}
          >
            <IconLanguage size={17} />
            {tr('EN', '中文')}
          </button>
          <button
            className="icon"
            aria-label={dark ? tr('浅色模式', 'Light mode') : tr('深色模式', 'Dark mode')}
            title={dark ? tr('浅色模式', 'Light mode') : tr('深色模式', 'Dark mode')}
            onClick={() => setDark(!dark)}
          >
            {dark ? <IconSun /> : <IconMoon />}
          </button>
        </header>
        <div className="canvas">
          <div className="title">
            <div>
              <h1>{pages[page][0]}</h1>
              <p>{pages[page][2]}</p>
            </div>
            <div className="toolbar">
              <button className="btn" onClick={() => open('import')}>
                <IconUpload />
                {tr('导入 API', 'Import API')}
              </button>
              {buildButton}
            </div>
          </div>
          {page === 0 && (
            <>
              <Pipeline
                project={project}
                format={project.fromCurl ? 'cURL' : parsed.format}
                count={count}
                active={target}
                select={(s) => {
                  setTarget(s);
                  if (matchMedia('(max-width: 1050px)').matches) open('code');
                }}
                source={() => open('source')}
              />
              <div className="split primary-grid">
                {list}
                <Preview
                  target={target}
                  select={setTarget}
                  text={snippetText}
                  expand={() => open('code')}
                  debug={() => go(2)}
                  isSelected={selection.has(current.id)}
                />
              </div>
            </>
          )}
          {page === 6 && (
            <Permissions
              key={project.key}
              ops={ops}
              project={project}
              update={update}
              details={parsed.details}
            />
          )}
          {page === 7 && <Clients key={project.key} contract={contract} policy={() => go(6)} />}
          {page === 1 && list}
          {page === 2 && (
            <Debug
              key={project.key}
              ops={ops}
              op={current}
              choose={setFocus}
              demo={project.demo}
              sample={project.sample}
            />
          )}
          {page === 3 &&
            (count ? (
              <Upgrade current={contract} project={project} replace={create} />
            ) : (
              <Empty text={tr('请先选择需要对比的接口', 'Select endpoints to compare')}>
                <button className="btn" onClick={() => go(0)}>
                  {tr('回工作台', 'Back to builder')}
                </button>
              </Empty>
            ))}
          {page === 4 &&
            (count ? (
              <Files key={contract.name} contract={contract} rules={project.rules} />
            ) : (
              <Empty text={tr('请先在工作台中勾选接口', 'Select endpoints in the builder first')}>
                <button className="btn" onClick={() => go(0)}>
                  {tr('回工作台', 'Back to builder')}
                </button>
              </Empty>
            ))}
          {page === 5 && (
            <section className="panel rules">
              <div className="panelhead">
                <h2>references/rules.md</h2>
                <Copy value={project.rules} />
              </div>
              <textarea
                spellCheck={false}
                aria-label={tr('Skill 规则', 'Skill rules')}
                value={project.rules}
                onChange={(e) => update({ rules: e.target.value })}
              />
              <div className="previewfoot">
                <span>
                  {project.rules.length}{' '}
                  {tr('字符 · 随工具包导出', 'characters · included in your bundle')}
                </span>
                <button className="link" onClick={() => go(4)}>
                  {tr('查看输出文件', 'View output files')} <IconArrowRight size={16} />
                </button>
              </div>
            </section>
          )}
        </div>
      </main>
      {dialog === 'import' && <Import onDone={create} close={close} />}
      {dialog === 'source' && (
        <Modal title={project.filename} close={close} wide>
          <div className="dialog-tools">
            <span>
              {parsed.format} · v{parsed.contract.version}
            </span>
            <Copy value={project.source} label={tr('复制', 'Copy')} />
            <button
              className="btn small"
              onClick={() => download(new Blob([project.source]), project.filename)}
            >
              <IconDownload />
              {tr('下载', 'Download')}
            </button>
          </div>
          <Code text={project.source.slice(0, 50000)} />
          {project.source.length > 50000 && (
            <p className="note">
              {tr(
                '仅显示前 50,000 个字符，下载后可查看全部。',
                'Showing the first 50,000 characters. Download the file for the full text.',
              )}
            </p>
          )}
        </Modal>
      )}
      {dialog === 'code' && (
        <Modal title={current.id} close={close} wide>
          <OutputTabs active={target} onChange={setTarget} />
          <Code text={snippetText} />
          <div className="actions">
            <Copy label={tr('复制代码', 'Copy code')} value={snippetText} />
            <button
              className="btn primary"
              onClick={() => {
                close();
                go(2);
              }}
            >
              {tr('调试请求', 'Test request')} <IconArrowRight />
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'projects' && (
        <Modal title={tr('切换项目', 'Switch project')} close={close}>
          <div className="body projects">
            {all.map((item) => (
              <button
                key={item.key}
                className={'project ' + (item === project ? 'current' : '')}
                onClick={() => switchTo(item.key)}
              >
                <span className="projicon">
                  <IconBox size={19} />
                </span>
                <span className="project-info">
                  <b>{parseSource(item.source).title}</b>
                  <small>
                    {item.filename} · v{parseSource(item.source).contract.version}
                  </small>
                </span>
                {item === project && <IconCheck size={18} />}
              </button>
            ))}
          </div>
          <div className="actions">
            <button className="btn primary" onClick={() => open('import')}>
              <IconPlus />
              {tr('导入新项目', 'Import project')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'package' && (
        <Modal title={tr('生成工具包', 'Build bundle')} close={close}>
          <div className="body package">
            <div className="notice">
              <IconCircleCheck />
              {count} {tr('个接口 ·', 'endpoints ·')} {contract.name}-toolforge.zip
            </div>
            {outputs.map((o, i) => (
              <div className="outLine" key={o}>
                <TargetIcon index={i} size={20} />
                <b>
                  {o} · {scoped(contract, targets[i]).operations.length} {tr('个', 'tools')}
                </b>
                <code>{['mcp.cjs', 'cli.cjs', 'skills/' + project.name + '/'][i]}</code>
              </div>
            ))}
            <p className="note">
              {tr(
                '包含独立运行脚本、请求示例和 Skill 规则。解压后使用 Node.js 22 或更高版本运行。',
                'Includes standalone scripts, examples and Skill rules. Extract the ZIP and run with Node.js 22 or later.',
              )}
            </p>
            <div className="inlinecode">
              <code>node cli.cjs --help</code>
              <Copy value="node cli.cjs --help" />
            </div>
            <button
              className="link"
              onClick={() => {
                close();
                go(7);
              }}
            >
              {tr('查看客户端接入配置', 'View client setup')} <IconArrowRight size={16} />
            </button>
            {warning && <p className="error">{warning}</p>}
          </div>
          <div className="actions">
            <button
              className="btn"
              onClick={() => {
                close();
                go(4);
              }}
            >
              {tr('查看文件', 'View files')}
            </button>
            <button className="btn primary" disabled={working} onClick={exportAll}>
              <IconDownload />
              {working ? tr('正在打包', 'Building…') : tr('下载 ZIP', 'Download ZIP')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'settings' && (
        <Modal title={tr('项目设置', 'Project settings')} close={close}>
          <div className="body">
            <label>
              {tr('工具包名称', 'Bundle name')}
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            {warning && <p className="error">{warning}</p>}
            <label className="remember">
              <input type="checkbox" checked={remember} onChange={() => setRemember(!remember)} />
              {tr('在当前浏览器中保留项目', 'Keep projects in this browser')}
            </label>
            <p className="note">
              {tr(
                '设置立即生效。关闭后会清除所有项目的本地缓存。当前页面仍可使用，刷新后恢复示例项目。请先导出需要保留的文件。',
                'Turning this off clears all saved projects immediately. You can keep working until you refresh. Export important files first.',
              )}
            </p>
            {!isSaved && remember && (
              <p className="error">
                {tr(
                  '浏览器存储不可用或容量不足。请及时下载工具包。',
                  'Local storage is unavailable or full. Download your bundle now.',
                )}
              </p>
            )}
            {!project.demo && (
              <button className="danger" onClick={() => open('delete')}>
                <IconTrash size={17} />
                {tr('移除当前项目', 'Remove project')}
              </button>
            )}
          </div>
          <div className="actions">
            <button className="btn primary" onClick={settingsSave}>
              {tr('保存名称', 'Save name')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'delete' && (
        <Modal title={tr('移除当前项目', 'Remove project')} close={close}>
          <div className="body">
            <p>
              {tr('将从此工作区移除', 'Remove')} {project.filename}{' '}
              {tr(
                '及其业务规则，原始文件不受影响。',
                'and its rules from this workspace? The original file stays intact.',
              )}
            </p>
          </div>
          <div className="actions">
            <button className="btn" onClick={close}>
              {tr('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              onClick={() => {
                const rest = all.filter((p) => p.key !== project.key);
                setAll(rest);
                switchTo(rest[0].key);
              }}
            >
              {tr('确认移除', 'Remove')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title={tr('使用指南', 'Quick guide')} close={close}>
          <div className="body guide">
            <h3>{tr('1　导入或体验示例', '1   Import an API')}</h3>
            <p>
              {tr(
                '点「导入 API」粘贴 cURL，选择 OpenAPI 3.0 / 3.1 或 Swagger 2.0 规范，或直接试用库存示例。点击流程图中的文件可查看源文档。',
                'Paste cURL or load an OpenAPI 3.0, 3.1 or Swagger 2.0 file. You can also use the inventory example. Select the diagram’s source file to view it.',
              )}
            </p>
            <h3>{tr('2　选择需要的接口', '2   Choose endpoints')}</h3>
            <p>
              {tr(
                '左侧复选框控制打包内容，点击接口行切换预览。预览不会联网。「发送请求」会访问目标 API，写入前会要求确认。可在「权限管理」单独控制每种工具。DELETE 默认仅预览。',
                'Check endpoints to include them. Select a row to preview it offline. Sending contacts the API. Confirm each write and review tool access in Permissions. DELETE starts in preview mode.',
              )}
            </p>
            <h3>{tr('3　下载和运行', '3   Download and run')}</h3>
            <p>
              {tr(
                '点击「生成工具包」，下载并解压。用 Node.js 22+ 执行下面的命令。MCP 客户端通过 stdio 启动 mcp.cjs。使用 Skill 时请复制整个技能文件夹。',
                'Build the bundle, extract the ZIP and run the command below with Node.js 22+. MCP clients run mcp.cjs over stdio. Copy the entire Skill folder when installing a Skill.',
              )}
            </p>
            <div className="inlinecode">
              <code>node cli.cjs --help</code>
              <Copy value="node cli.cjs --help" />
            </div>
            <h3>{tr('4　检查接口升级', '4   Check an upgrade')}</h3>
            <p>
              {tr(
                '用「版本对比」导入新规范，检查旧调用。在「Skill 规则」中维护业务知识，另存新版时规则会保留。',
                'Use Compare versions to replay your calls. Saving a new project preserves your custom Skill rules.',
              )}
            </p>
          </div>
        </Modal>
      )}
      {message && (
        <div role="status" className="toast">
          <IconCheck size={17} />
          {message}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
