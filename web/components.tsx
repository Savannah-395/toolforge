import { tr } from './locale.js';
import React, { useState, useEffect, useRef } from 'react';
import {
  IconMcp,
  IconTerminal2,
  IconFileText,
  IconCopy,
  IconCheck,
  IconX,
  IconFileCode2,
  IconChevronRight,
  IconBoltFilled,
  IconArrowsDiagonal,
  IconFolder,
} from '@tabler/icons-react';
import { outputs, type Output, type Workspace } from './data.js';

export const targetIcons = [IconMcp, IconTerminal2, IconFileText];
export const colors = ['lilac', 'mint', 'blue'];
export function TargetIcon({ index, size = 18 }: { index: number; size?: number }) {
  const Icon = targetIcons[index];
  return <Icon className={colors[index]} size={size} stroke={1.85} />;
}
export function Copy({ value, label }: { value: string; label?: string }) {
  const [done, set] = useState(false);
  const id = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(id.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const field = document.createElement('textarea');
      field.value = value;
      field.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
      (document.querySelector('dialog[open]') ?? document.body).appendChild(field);
      field.select();
      const ok = document.execCommand('copy');
      field.remove();
      if (!ok) {
        window.prompt(tr('请手动复制', 'Copy manually'), value);
        return;
      }
    }
    set(true);
    window.clearTimeout(id.current);
    id.current = window.setTimeout(() => set(false), 1600);
  }
  return (
    <button
      className={'copy ' + (label ? 'btn small' : 'icon') + (done ? ' copied' : '')}
      aria-label={done ? tr('已复制', 'Copied') : tr('复制代码', 'Copy code')}
      title={done ? tr('已复制', 'Copied') : tr('复制代码', 'Copy code')}
      onClick={copy}
    >
      {done ? <IconCheck /> : <IconCopy />}
      {label && (done ? tr('已复制', 'Copied') : label)}
    </button>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <div className="modalhead">
          <h2>{title}</h2>
          <button className="icon" aria-label={tr('关闭', 'Close')} onClick={close}>
            <IconX />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
const tokens =
  /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null|\d+)\b|--[\w-]+|#.*$|\bnode\b)/g;
export function Code({ text }: { text: string }) {
  return (
    <div className="code" tabIndex={0}>
      <pre>
        {text.split('\n').map((line, i) => (
          <div key={i} className="line">
            <span className="ln" aria-hidden="true">
              {i + 1}
            </span>
            <span>
              {line.split(tokens).map((part, k) =>
                !part ? null : k % 2 === 0 ? (
                  part
                ) : (
                  <span
                    key={k}
                    className={
                      part.startsWith('"')
                        ? line.includes(part + ':')
                          ? 'prop'
                          : 'val'
                        : part.startsWith('#')
                          ? 'comment'
                          : part.startsWith('--')
                            ? 'prop'
                            : 'keyword'
                    }
                  >
                    {part}
                  </span>
                ),
              )}
            </span>
          </div>
        ))}
      </pre>
    </div>
  );
}
export function Pipeline({
  project,
  format,
  count,
  active,
  select,
  source,
}: {
  project: Workspace;
  format: string;
  count: number;
  active: Output;
  select: (s: Output) => void;
  source: () => void;
}) {
  return (
    <section className="flow" aria-label={tr('工具生成流程', 'Tool generation flow')}>
      <div className="grid-dots" />
      <div className="diagram">
        <div className="wires">
          <svg
            height="100%"
            width="100%"
            viewBox="0 0 600 200"
            preserveAspectRatio="none"
            fill="none"
            aria-hidden="true"
          >
            {[
              'M 0 100 H300',
              'M300 100 H355 C461 100 408 34 522 34 H600',
              'M300 100 H600',
              'M300 100 H355 C461 100 408 166 522 166 H600',
            ].map((d, i) => (
              <g key={d} className={!i || outputs[i - 1] === active ? 'hot' : ''}>
                <path d={d} className="trace" />
                <path
                  d={d}
                  className="signal"
                  pathLength="100"
                  style={{ animationDelay: i ? '1.6s' : '0s' }}
                />
              </g>
            ))}
          </svg>
        </div>
        <button className="source" onClick={source} title={tr('查看接口文档', 'View API document')}>
          <span className="filebadge">
            <IconFileCode2 size={24} />
          </span>
          <span className="source-text">
            <b>{project.filename}</b>
            <small>{format}</small>
          </span>
          <span className="socket" />
        </button>
        <div className="engine" aria-hidden="true">
          <div className="halo" />
          <div className="layer base" />
          <div className="layer slab bot" />
          <div className="layer slab mid" />
          <div className="layer slab top">
            <IconBoltFilled className="bolt" size={50} />
          </div>
        </div>
        <div className="flow-outputs">
          {outputs.map((label, i) => (
            <button
              key={label}
              onClick={() => select(label)}
              aria-pressed={label === active}
              className={label === active ? 'chosen' : ''}
            >
              <span className="socket" />
              <TargetIcon index={i} size={20} />
              <b>{label}</b>
              <IconChevronRight size={15} className="dim end" />
            </button>
          ))}
        </div>
      </div>
      <span className="fig-cap">
        <span className="status-dot" />
        {count
          ? tr(`已选 ${count} 个接口`, `${count} selected`)
          : tr('待选择接口', 'Select endpoints')}
      </span>
    </section>
  );
}
export function OutputTabs({
  active,
  onChange,
}: {
  active: Output;
  onChange: (v: Output) => void;
}) {
  return (
    <div className="tabs">
      {outputs.map((label, i) => (
        <button
          className={active === label ? 'active' : ''}
          aria-pressed={active === label}
          onClick={() => onChange(label)}
          key={label}
        >
          <TargetIcon index={i} size={16} />
          {label}
        </button>
      ))}
    </div>
  );
}
export function Empty({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <IconFolder size={32} />
      <p>{text}</p>
      {children}
    </div>
  );
}
export function Preview({
  target,
  select,
  text,
  expand,
  debug,
  isSelected,
}: {
  target: Output;
  select: (v: Output) => void;
  text: string;
  expand: () => void;
  debug: () => void;
  isSelected: boolean;
}) {
  return (
    <section className="panel preview">
      <div className="panelhead">
        <h2>{tr('工具预览', 'Tool preview')}</h2>
        <span className="grow" />
        <Copy value={text} />
        <button
          className="icon"
          aria-label={tr('展开预览', 'Expand preview')}
          onClick={expand}
          title={tr('展开预览', 'Expand preview')}
        >
          <IconArrowsDiagonal />
        </button>
      </div>
      <OutputTabs active={target} onChange={select} />
      <Code text={text} />
      <div className="previewfoot">
        <span className="muted">
          {isSelected
            ? tr('已加入工具包', 'Included in bundle')
            : tr('此接口未勾选', 'Not selected')}
        </span>
        <button className="link" onClick={debug}>
          {tr('调试请求', 'Test request')} <IconChevronRight size={15} />
        </button>
      </div>
    </section>
  );
}
export function Drop({ load, error }: { load: (file: File) => void; error: (s: string) => void }) {
  const [over, set] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const use = (file?: File) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      error(tr('文件过大，最大支持 8 MiB。', 'Files must be 8 MiB or smaller.'));
      return;
    }
    load(file);
  };
  return (
    <>
      <input
        type="file"
        aria-label={tr('选择 OpenAPI 文件', 'Choose OpenAPI file')}
        hidden
        accept=".json,.yaml,.yml,.curl,.txt"
        ref={ref}
        onChange={(e) => {
          use(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button
        className={'drop ' + (over ? 'over' : '')}
        onClick={() => ref.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          set(true);
        }}
        onDragLeave={() => set(false)}
        onDrop={(e) => {
          e.preventDefault();
          set(false);
          use(e.dataTransfer.files[0]);
        }}
      >
        <IconFileCode2 size={31} />
        <b>{tr('拖入文件，或点击选择', 'Drop a file here or click to browse')}</b>
        <small>OpenAPI 3.0 / 3.1 · Swagger 2.0 · cURL · 8 MiB</small>
      </button>
    </>
  );
}
