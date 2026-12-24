import { useState } from 'react';
import {
  IconBrandOpenai,
  IconBrandVscode,
  IconDeviceDesktop,
  IconTerminal2,
  IconCube,
  IconRobot,
  IconDownload,
  IconArrowUpRight,
  IconCheck,
  IconShieldCheck,
  IconChevronRight,
} from '@tabler/icons-react';
import { clientConfig, clientIds, clients, type ClientId } from '../src/clients.js';
import { scoped } from '../src/policy.js';
import type { Contract } from '../src/model.js';
import { tr } from './locale.js';
import { download } from './data.js';
import { Copy, Code, Empty } from './components.js';

const icons = {
  codex: IconBrandOpenai,
  'claude-desktop': IconDeviceDesktop,
  'claude-code': IconTerminal2,
  cursor: IconCube,
  vscode: IconBrandVscode,
  openclaw: IconRobot,
};
type OS = 'macOS' | 'Windows' | 'Linux';
const desktopPaths: Record<OS, string> = {
  macOS: '~/Library/Application Support/Claude/claude_desktop_config.json',
  Windows: '%APPDATA%\\Claude\\claude_desktop_config.json',
  Linux: 'claude_desktop_config.json',
};
export function Clients({ contract, policy }: { contract: Contract; policy: () => void }) {
  const [id, select] = useState<ClientId>('codex');
  const [dir, setDir] = useState('');
  const [node, setNode] = useState('');
  const [os, setOS] = useState<OS>(() =>
    /Win/i.test(navigator.platform)
      ? 'Windows'
      : /Mac/i.test(navigator.platform)
        ? 'macOS'
        : 'Linux',
  );
  const n = scoped(contract, 'mcp').operations.length;
  if (!n)
    return (
      <Empty
        text={tr(
          '请在权限管理中为至少一个已选接口开启 MCP。',
          'Enable MCP for a selected endpoint in Permissions.',
        )}
      >
        <button className="btn" onClick={policy}>
          {tr('权限管理', 'Permissions')}
        </button>
      </Empty>
    );
  const target = clients[id];
  const sample =
    (os === 'Windows'
      ? 'C:\\Tools\\'
      : os === 'Linux'
        ? '/home/alex/tools/'
        : '/Users/alex/tools/') + contract.name;
  const file =
    id === 'claude-desktop'
      ? desktopPaths[os]
      : os === 'Windows'
        ? target.path.replace(/^~\//, '%USERPROFILE%/').replaceAll('/', '\\')
        : target.path;
  const cmd = 'node setup.cjs ' + id;
  const configFile = contract.name + '-' + id + (id === 'codex' ? '.toml' : '.json');
  let code = '',
    error = '';
  try {
    code = clientConfig(id, contract, dir.trim() || sample, node.trim() || 'node');
  } catch {
    error = tr(
      '请填写解压目录的绝对路径，Node 路径可留空。',
      'Use an absolute bundle folder. Leave the Node path empty or use an absolute executable path.',
    );
  }
  const ready = !!dir.trim() && !!code;
  const place =
    id === 'claude-code' || id === 'cursor' || id === 'vscode'
      ? tr('项目目录', 'Project root')
      : tr('用户配置', 'User settings');
  return (
    <div className="client-grid">
      <div className="client-left">
        <section className="panel">
          <div className="panelhead">
            <h2>{tr('选择客户端', 'Choose client')}</h2>
            <span className="total">{clientIds.length}</span>
          </div>
          <div className="client-list">
            {clientIds.map((k) => {
              const Glyph = icons[k];
              return (
                <button
                  key={k}
                  aria-pressed={k === id}
                  className={'client-item ' + (k === id ? 'active' : '')}
                  onClick={() => select(k)}
                >
                  <Glyph size={19} />
                  <span>{clients[k].name}</span>
                  {k === id ? <IconCheck size={16} /> : <IconChevronRight size={15} />}
                </button>
              );
            })}
          </div>
        </section>
        <div className="client-info">
          <IconShieldCheck size={19} />
          <div>
            <strong>{tr('预览模式', 'Preview mode')}</strong>
            <p>
              {tr(
                '配置不会包含密钥。客户端可预览请求，不会访问业务 API。',
                'No secrets are included. The client previews requests without contacting your API.',
              )}
            </p>
          </div>
        </div>
      </div>
      <section className="panel client-main">
        <div className="panelhead">
          <h2>{target.name}</h2>
          <b className="stdio-label">stdio</b>
          <span className="grow" />
          <small className="dim">
            {n} MCP {tr('工具', n === 1 ? 'tool' : 'tools')}
          </small>
          <a href={target.doc} target="_blank" rel="noopener noreferrer">
            {tr('官方文档', 'Docs')}
            <IconArrowUpRight size={15} />
          </a>
        </div>
        <div className="body">
          <div className="client-step">
            <b>1</b>
            <h3>{tr('在解压目录自动生成配置', 'Generate your configuration')}</h3>
          </div>
          <p className="note">
            {tr(
              '生成并解压工具包，在解压目录执行下方命令。输出使用本机实际路径，不会修改客户端文件。',
              'Build and extract your bundle, then run this command in its folder. It prints the correct local paths and leaves client settings untouched.',
            )}
          </p>
          <div className="inlinecode">
            <code>{cmd}</code>
            <Copy value={cmd} label={tr('复制命令', 'Copy command')} />
          </div>
          <div className="client-step">
            <b>2</b>
            <h3>{tr('合并到客户端配置', 'Merge the server entry')}</h3>
            <span className="grow" />
            <select
              aria-label={tr('操作系统', 'Operating system')}
              value={os}
              onChange={(e) => {
                setOS(e.target.value as OS);
                setDir('');
                setNode('');
              }}
            >
              {Object.keys(desktopPaths).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
          <div className="client-location">
            <small>{place}</small>
            <code>{file}</code>
            <Copy value={file} />
          </div>
          <p className="note">
            {tr('保留其他配置，将同名服务条目合并到', 'Merge only this server’s entry under')}{' '}
            <code>{target.group}</code>
            {tr(
              '，重新加载客户端，检查工具列表。',
              '. Reload the client and check its tools list.',
            )}
          </p>
          <div className="client-manual">
            <div className="client-fields">
              <label>
                {tr('工具包解压目录', 'Bundle directory')}
                <input
                  value={dir}
                  aria-label={tr('工具包解压目录', 'Bundle directory')}
                  placeholder={sample}
                  onChange={(e) => setDir(e.target.value)}
                  spellCheck={false}
                />
              </label>
              <label>
                {tr('Node 路径（选填）', 'Node path (optional)')}
                <input
                  value={node}
                  placeholder="node"
                  onChange={(e) => setNode(e.target.value)}
                  spellCheck={false}
                />
              </label>
            </div>
            {error ? (
              <p className="error" role="alert">
                {error}
              </p>
            ) : (
              <>
                <div className="client-output">
                  <div>
                    <span>{id === 'codex' ? 'TOML' : 'JSON'}</span>
                    <small>
                      {ready
                        ? tr('本机配置', 'Local configuration')
                        : tr(
                            '示例路径，填写目录后可下载',
                            'Example path · enter a directory to download',
                          )}
                    </small>
                    <span className="grow" />
                    {ready && <Copy value={code} />}
                    <button
                      className="icon"
                      disabled={!ready}
                      title={tr('下载配置', 'Download config')}
                      aria-label={tr('下载配置', 'Download config')}
                      onClick={() => download(new Blob([code], { type: 'text/plain' }), configFile)}
                    >
                      <IconDownload size={16} />
                    </button>
                  </div>
                  <Code text={code.trimEnd()} />
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
