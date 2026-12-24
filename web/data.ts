import { tr, diagnostic } from './locale.js';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { enabled, targets, type Policy } from '../src/policy.js';
import type { CurlSample } from '../src/curl.js';
import { bodySample, type Value } from '../src/body.js';
import { stringify } from 'yaml';
import { compileText } from '../src/compiler.js';
import {
  argvFor,
  checkName,
  example,
  fromFlag,
  preview,
  slug,
  type Contract,
  type Operation,
} from '../src/model.js';
import { layout, render, shellWord } from '../src/templates.js';
import { describe } from '../src/tool.js';

declare const __RUNTIME__: string;
declare const __LICENSES__: string;

export type Workspace = {
  key: string;
  filename: string;
  name: string;
  source: string;
  selected: string[];
  policy?: Policy;
  pending?: string[];
  fromCurl?: boolean;
  sample?: CurlSample;
  rules: string;
  demo?: boolean;
};
export const outputs = ['MCP Server', 'CLI', 'Agent Skill'] as const;
export type Output = (typeof outputs)[number];

export function demoSource(upgrade = false) {
  const param = (name: string, location = 'query', required = false, type = 'string') => ({
    name,
    in: location,
    required,
    schema: { type },
  });
  const warehouse = param('warehouse', 'query', upgrade);
  const orders = param('status');
  const page = param('page', 'query', false, 'integer');
  const tenant = param('X-Tenant-Id', 'header', true);
  const op = (operationId: string, summary: string, ...params: ReturnType<typeof param>[]) => ({
    operationId,
    summary,
    parameters: [...params, tenant],
    responses: { '200': { description: 'OK' } },
  });
  const mutation = (id: string, summary: string, field: string) => ({
    ...op(id, summary, param('sku', 'path', true)),
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: [field],
            additionalProperties: false,
            properties: {
              [field]: { type: 'integer', ...(field === 'quantity' ? { minimum: 0 } : {}) },
            },
          },
        },
      },
    },
  });
  return stringify({
    openapi: '3.0.3',
    info: { title: 'Inventory API', version: upgrade ? '2.0.0' : '1.0.0' },
    paths: {
      '/stock/{sku}': {
        get: op('getStock', tr('查询商品库存', 'Get stock'), param('sku', 'path', true), warehouse),
        post: mutation('adjustStock', tr('调整库存', 'Adjust stock'), 'delta'),
        put: mutation('setStock', tr('设置库存', 'Set stock'), 'quantity'),
        patch: mutation('updateStock', tr('更新库存数量', 'Update quantity'), 'quantity'),
        delete: op('deleteStock', tr('删除库存记录', 'Delete stock'), param('sku', 'path', true)),
      },
      '/warehouses': { get: op('listWarehouses', tr('获取仓库列表', 'List warehouses'), page) },
      '/products': {
        get: op('listProducts', tr('获取商品列表', 'List products'), page, param('category')),
      },
      '/products/{id}': {
        get: op('getProduct', tr('查询商品详情', 'Get product'), param('id', 'path', true)),
      },
      '/orders': { get: op('listOrders', tr('获取订单列表', 'List orders'), page, orders) },
      '/orders/{id}': {
        get: op('getOrder', tr('查询订单详情', 'Get order'), param('id', 'path', true)),
      },
      '/suppliers': { get: op('listSuppliers', tr('获取供应商', 'List suppliers'), page) },
      '/shipments': {
        get: op('listShipments', tr('查询发货记录', 'List shipments'), page, orders),
      },
      '/movements': {
        get: op('listMovements', tr('获取出入库明细', 'List stock movements'), page, param('sku')),
      },
      '/categories': { get: op('listCategories', tr('获取商品分类', 'List categories')) },
    },
  });
}
const sampleRules = [
  '# 库存查询规则\n\n- 若有多个可用仓库，先询问用户要查询哪个仓库。\n- 在结果中注明仓库、商品编号和数量单位。\n',
  '# Inventory lookup rules\n\n- If several warehouses match, ask the user which one to use.\n- Include the warehouse, SKU and unit of measure in the result.\n',
] as const;
export function defaultRules(value?: string) {
  return value !== undefined && !sampleRules.some((x) => x === value) ? value : tr(...sampleRules);
}
export function seed(): Workspace {
  const source = demoSource();
  return {
    key: 'demo',
    demo: true,
    source,
    name: 'inventory',
    filename: 'inventory-api.yaml',
    selected: compileText(source)
      .contract.operations.slice(0, 6)
      .map((op) => op.id),
    rules: defaultRules(),
  };
}

export function parseSource(source: string) {
  const parsed = compileText(source, 'studio', undefined, true, true);
  if (!parsed.contract.operations.length)
    throw new Error(
      tr('没有可用的接口。', 'No endpoints available. ') +
        (parsed.skipped[0] ?? tr('请检查 paths。', 'Check the paths section.')),
    );
  const raw = slug(parsed.title);
  let name = 'my-api';
  try {
    name = checkName(raw);
  } catch {
    /* editable fallback for non-Latin titles */
  }
  return { ...parsed, name };
}

export function buildFiles(contract: Contract, rules: string) {
  const files = render(contract, contract.operations.map(example), __RUNTIME__, __LICENSES__);
  files[layout(contract.name).rules] = rules;
  return files;
}

export async function pack(contract: Contract, rules: string) {
  const files = buildFiles(contract, rules);
  const manual = layout(contract.name).rules;
  const contents: Zippable = {};
  const hashes: Record<string, string> = {};
  if (!crypto.subtle)
    throw new Error(
      tr(
        '请通过本地文件或 localhost 打开 Studio。',
        'Open Studio as a local file or on localhost.',
      ),
    );
  for (const [path, value] of Object.entries(files)) {
    const bytes = strToU8(value);
    contents[path] = [
      bytes,
      { os: 3, attrs: (value.startsWith('#!') ? 0o100755 : 0o100644) << 16 },
    ];
    if (path !== manual) {
      const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
      hashes[path] = Array.from(new Uint8Array(hash))
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('');
    }
  }
  const manifest = {
    format: 1,
    name: contract.name,
    only: contract.operations.map((o) => o.id),
    files: hashes,
  };
  contents['.toolforge.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n');
  return new Blob([new Uint8Array(zipSync(contents, { level: 6 }))], { type: 'application/zip' });
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function defaults(op: Operation, demo?: boolean) {
  const row = example(op);
  const sample: Record<string, string> = demo
    ? { sku: 'A001', warehouse: 'WH01', 'x-tenant-id': 'T01', id: '1001', page: '1' }
    : {};
  const fields = Object.fromEntries(
    op.params.map((p) => [p.key, sample[p.key] ?? String(row.input[p.key] ?? '')]),
  );
  if (op.body)
    fields.body = op.body.required
      ? JSON.stringify(
          demo && op.method === 'POST'
            ? { delta: 5 }
            : demo
              ? { quantity: 150 }
              : (row.input.body ?? bodySample(op.body.schema)),
          null,
          2,
        )
      : '';
  return fields;
}
export function parseValues(op: Operation, values: Record<string, string>) {
  const input: Record<string, Value> = {};
  for (const p of op.params) if (values[p.key]) input[p.key] = fromFlag(p, values[p.key]);
  if (op.body && values.body?.trim()) {
    try {
      input.body = JSON.parse(values.body);
    } catch {
      throw new Error(
        tr(
          '请求体不是有效的 JSON，请检查双引号和逗号。',
          'Invalid JSON body. Check commas and double quotes.',
        ),
      );
    }
  }
  return { input, request: preview(op, input) };
}
export function snippet(op: Operation, target: Output, demo: boolean | undefined) {
  if (!enabled(op, targets[outputs.indexOf(target)]))
    return (
      tr('此接口未向 ', 'This endpoint is disabled for ') +
      target +
      tr(' 开放。请前往「权限管理」修改。', '. Change this in Permissions.')
    );
  if (target === 'MCP Server') return JSON.stringify(describe(op), null, 2);
  const { input } = demo ? parseValues(op, defaults(op, true)) : example(op);
  const argv = argvFor({ operation: op.id, input }).map(shellWord);
  if (target === 'CLI')
    return (
      ['node cli.cjs ' + argv[0], ...argv.slice(1).map((s) => '  ' + s)].join(' \\\n') +
      tr('\n\n# 参数帮助\nnode cli.cjs ', '\n\n# Parameter help\nnode cli.cjs ') +
      op.id +
      ' --help'
    );
  return [
    '## ' + op.id,
    '',
    op.method + ' `' + op.path + '`',
    '',
    ...op.params.map(
      (p) =>
        '- `--' +
        p.key +
        '` · ' +
        p.location +
        ' `' +
        p.name +
        '` · ' +
        p.type +
        ' · ' +
        (p.required ? 'required' : 'optional'),
    ),
    '',
    ...(op.body
      ? ['- `--body` · ' + op.body.media + ' · ' + (op.body.required ? 'required' : 'optional')]
      : []),
    '~~~~sh',
    'node scripts/cli.cjs ' + argvFor(example(op)).map(shellWord).join(' '),
    '~~~~',
  ].join('\n');
}
export const err = (e: unknown) => diagnostic(e instanceof Error ? e.message : String(e));
export const bytes = (s: string) => new TextEncoder().encode(s).length;
export function readSaved(): Workspace[] {
  try {
    const cached = JSON.parse(localStorage.getItem('tf-projects-v1') || 'null');
    if (
      Array.isArray(cached) &&
      cached.length &&
      cached.every(
        (p) =>
          typeof p.filename === 'string' &&
          typeof p.rules === 'string' &&
          Array.isArray(p.selected) &&
          checkName(p.name) &&
          parseSource(p.source),
      )
    )
      return cached.map((p: Workspace) =>
        p.demo && p.key === 'demo' && !p.source.includes('deleteStock')
          ? { ...p, source: demoSource() }
          : p,
      );
  } catch {}
  return [seed()];
}
