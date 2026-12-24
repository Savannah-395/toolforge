import { tr } from './locale.js';
import { useRef, useState } from 'react';
import {
  IconSearch,
  IconShieldCheck,
  IconUpload,
  IconDownload,
  IconShieldLock,
  IconX,
  IconCheck,
  IconLock,
} from '@tabler/icons-react';
import { type Operation } from '../src/model.js';
import {
  access,
  enabled,
  targets,
  applyPolicy,
  type Policy,
  type Access,
  type Mode,
} from '../src/policy.js';
import { download, err, type Workspace } from './data.js';
import { TargetIcon, Empty, Modal } from './components.js';

const executionLabels = (): Record<Mode, string> => ({
  allow: tr('允许查询', 'Allow reads'),
  confirm: tr('每次确认', 'Confirm'),
  preview: tr('仅预览', 'Preview only'),
  deny: tr('禁用', 'Disabled'),
});
const labels = ['MCP', 'CLI', 'Skill'];
export function Permissions({
  ops,
  project,
  update,
  details,
}: {
  ops: Operation[];
  project: Workspace;
  update: (patch: Partial<Workspace>) => void;
  details: Record<string, string>;
}) {
  const modes = executionLabels();
  const [filter, setFilter] = useState('全部');
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [proposal, propose] = useState<{ policy: Policy; selected: string[] }>();
  const [error, fail] = useState('');
  async function load(file: File) {
    fail('');
    try {
      if (file.size > 1024 * 1024)
        throw new Error(tr('策略文件不能超过 1 MiB。', 'Policy files must be 1 MiB or smaller.'));
      let raw;
      try {
        raw = JSON.parse(await file.text());
      } catch {
        throw new Error(
          tr('请使用 ToolForge JSON 策略文件。', 'Choose a ToolForge policy JSON file.'),
        );
      }
      const clean = ops.map(({ access, ...op }) => op);
      const result = applyPolicy(
        { format: 1, name: project.name, version: '1', operations: clean },
        raw,
      );
      const imported = Object.keys(raw).filter((id) => !pending.has(id));
      if (!imported.length)
        throw new Error(
          tr('没有可以应用策略的接口。', 'No available endpoints match this policy.'),
        );
      const policy = Object.fromEntries(
        result.operations.map((o) => [
          o.id,
          pending.has(o.id) ? { mode: 'deny' as const } : access(o),
        ]),
      );
      propose({ policy, selected: imported });
    } catch (e) {
      fail(err(e));
    }
  }
  const selected = new Set(project.selected);
  const pending = new Set(project.pending ?? []);
  const visible = ops.filter(
    (op) =>
      (filter === '全部' ||
        (filter === '已选' && selected.has(op.id)) ||
        (filter === '写入' && op.method !== 'GET') ||
        (filter === '待审核' && pending.has(op.id))) &&
      [op.method, op.path, op.id, details[op.id]]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  function edit(op: Operation, patch: Partial<Access>) {
    const rule = access(op, patch);
    if (pending.has(op.id) && rule.mode !== 'deny') {
      pending.delete(op.id);
      selected.add(op.id);
    }
    update({
      policy: { ...project.policy, [op.id]: rule },
      pending: [...pending],
      selected: [...selected],
    });
  }
  function save() {
    const rules = Object.fromEntries(
      ops.filter((o) => selected.has(o.id)).map((op) => [op.id, access(op)]),
    );
    download(
      new Blob([JSON.stringify(rules, null, 2) + '\n'], { type: 'application/json' }),
      project.name + '-policy.json',
    );
  }
  return (
    <div className="perm">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {proposal && (
        <Modal title={tr('应用权限策略', 'Apply policy')} close={() => propose(undefined)}>
          <div className="body">
            <p>
              {tr('将替换当前权限并勾选', 'Replace current permissions and select')}{' '}
              {proposal.selected.length}{' '}
              {tr(
                '个接口。未列出及待审核的接口将保持禁用。',
                'endpoints. Unlisted or pending operations remain disabled.',
              )}
            </p>
            {targets.map((k, i) => (
              <p key={k}>
                {labels[i]}　
                {
                  ops.filter(
                    (op) => proposal.policy[op.id]?.mode !== 'deny' && proposal.policy[op.id]?.[k],
                  ).length
                }{' '}
                {tr('个可用接口', 'available')}
              </p>
            ))}
            <p className="note">
              {tr(
                '更改可能开放新的调用权限。请确认策略文件来源可信。',
                'This can grant new permissions. Check that you trust the policy file.',
              )}
            </p>
          </div>
          <div className="actions">
            <button className="btn" onClick={() => propose(undefined)}>
              {tr('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              onClick={() => {
                update(proposal);
                propose(undefined);
              }}
            >
              {tr('应用策略', 'Apply policy')}
            </button>
          </div>
        </Modal>
      )}
      {pending.size > 0 && (
        <div className="notice">
          <IconShieldLock /> {pending.size}{' '}
          {tr(
            '个写接口待审核，当前已禁用。选定执行策略后会加入工具包。',
            'writes are blocked pending review. Set a policy to include them.',
          )}
        </div>
      )}
      <div className="panel">
        <div className="permbar">
          <div className="switch">
            {[
              '全部',
              '已选',
              '写入',
              ...(pending.size || filter === '待审核' ? ['待审核'] : []),
            ].map((f) => (
              <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                {tr(
                  f,
                  (
                    { 全部: 'All', 已选: 'Selected', 写入: 'Writes', 待审核: 'Review' } as Record<
                      string,
                      string
                    >
                  )[f],
                )}
              </button>
            ))}
          </div>
          <div className="permsearch">
            <IconSearch size={17} />
            <input
              aria-label={tr('筛选权限', 'Filter permissions')}
              placeholder={tr('搜索接口、方法或路径', 'Search endpoints')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {q && (
              <button onClick={() => setQ('')} aria-label={tr('清除权限筛选', 'Clear filter')}>
                <IconX size={15} />
              </button>
            )}
          </div>
          <input
            type="file"
            hidden
            ref={input}
            aria-label={tr('选择权限策略', 'Choose policy file')}
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void load(f);
              e.target.value = '';
            }}
          />
          <button className="btn small" onClick={() => input.current?.click()}>
            <IconUpload />
            {tr('导入策略', 'Import policy')}
          </button>
          <button
            className="btn small"
            onClick={save}
            disabled={!selected.size}
            title={tr(
              '导出已选接口的策略，可用于命令行 --policy',
              'Export selected rules for the CLI --policy option',
            )}
          >
            <IconDownload />
            {tr('导出策略', 'Export policy')}
          </button>
        </div>
        <div className="permlist">
          <div className="permg permhead">
            <span>
              {tr('接口范围', 'Endpoint scope')} <b>{visible.length}</b>
            </span>
            {targets.map((k, i) => (
              <span key={k}>
                <TargetIcon index={i} size={16} />
                {labels[i]}
              </span>
            ))}
            <span>{tr('执行策略', 'Execution')}</span>
          </div>
          {visible.map((op) => {
            const r = access(op);
            const denied = r.mode === 'deny';
            const included = selected.has(op.id);
            return (
              <div key={op.id} className={'permg permrow' + (denied ? ' denied' : '')}>
                <div className="permroute">
                  <button
                    role="checkbox"
                    aria-label={tr('加入工具包 ', 'Include in bundle ') + op.id}
                    className={'cb ' + (included ? 'checked' : '')}
                    aria-checked={included}
                    disabled={pending.has(op.id)}
                    onClick={() => {
                      if (included) selected.delete(op.id);
                      else selected.add(op.id);
                      update({ selected: [...selected] });
                    }}
                  >
                    {included && <IconCheck />}
                  </button>
                  <span className={'get method ' + op.method}>{op.method}</span>
                  <span className="permname">
                    <code title={op.path}>{op.path}</code>
                    <small>
                      {details[op.id]}
                      {details[op.id] !== op.id ? ' · ' + op.id : ''}
                    </small>
                  </span>
                  {pending.has(op.id) && <b>{tr('待审核', 'Review')}</b>}
                </div>
                {targets.map((k, i) => (
                  <button
                    key={k}
                    role="switch"
                    className="permchoice"
                    disabled={denied}
                    aria-label={labels[i] + ' ' + op.id}
                    aria-checked={enabled(op, k)}
                    onClick={() => edit(op, { [k]: !r[k] })}
                  >
                    <small>{labels[i]}</small>
                    <i>{denied && <IconLock size={10} />}</i>
                  </button>
                ))}
                <div className={'permmode ' + r.mode}>
                  <select
                    aria-label={tr('执行策略 ', 'Execution policy ') + op.id}
                    value={r.mode}
                    onChange={(e) => edit(op, { mode: e.target.value as Mode })}
                  >
                    {(Object.keys(modes) as Mode[])
                      .filter((m) => op.method === 'GET' || m !== 'allow')
                      .map((m) => (
                        <option key={m} value={m}>
                          {modes[m]}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            );
          })}
          {!visible.length && <Empty text={tr('没有匹配的接口', 'No matching endpoints')} />}
        </div>
        <div className="permfoot">
          <span>
            <IconShieldCheck size={18} />
            {tr('已选', 'Selected')} {selected.size} {tr('个接口', 'endpoints')}
          </span>
          {targets.map((k, i) => (
            <span key={k}>
              {labels[i]} <b>{ops.filter((o) => selected.has(o.id) && enabled(o, k)).length}</b>
            </span>
          ))}
        </div>
      </div>
      <div className="permhelp">
        <p>
          <strong>{tr('工具范围', 'Tool access')}</strong>　
          {tr(
            '勾选接口加入工具包。关闭某个入口后，该工具无法列出或调用此接口。',
            'Select endpoints for the bundle. Disabled tools cannot list or call that operation.',
          )}
        </p>
        <p>
          <strong>{tr('执行策略', 'Execution')}</strong>　
          {tr(
            '策略同步限制项目接口调试。手动请求独立使用。真实写入始终需要确认，删除默认仅预览。',
            'These rules also apply to project requests. Manual requests are separate. Writes need confirmation and DELETE defaults to preview.',
          )}
        </p>
      </div>
    </div>
  );
}
