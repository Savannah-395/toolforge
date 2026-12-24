import type { Contract, Operation } from './model.js';

export const targets = ['mcp', 'cli', 'skill'] as const;
export type Target = (typeof targets)[number];
export type Mode = 'allow' | 'confirm' | 'preview' | 'deny';
export type Access = Record<Target, boolean> & { mode: Mode };
export type Policy = Record<string, Partial<Access>>;

export function access(op: Operation, change?: Partial<Access>): Access {
  const fallback: Access = {
    mcp: true,
    cli: true,
    skill: true,
    mode: op.method === 'GET' ? 'allow' : op.method === 'DELETE' ? 'preview' : 'confirm',
  };
  const result = { ...fallback, ...op.access, ...change };
  if (
    Object.keys(result).some((k) => !Object.hasOwn(fallback, k)) ||
    targets.some((k) => typeof result[k] !== 'boolean') ||
    !['allow', 'confirm', 'preview', 'deny'].includes(result.mode)
  )
    throw new Error('Invalid policy for ' + op.id);
  if (op.method !== 'GET' && result.mode === 'allow')
    throw new Error('Writes require confirm, preview or deny: ' + op.id);
  return result;
}
export function enabled(op: Operation, target: Target) {
  const rule = access(op);
  return rule.mode !== 'deny' && rule[target];
}
export function scoped(c: Contract, target: Target): Contract {
  return { ...c, operations: c.operations.filter((o) => enabled(o, target)) };
}
export function changedRoute(before: Operation | undefined, op: Operation) {
  return !before || before.method !== op.method || before.path !== op.path;
}
export function applyPolicy(
  next: Contract,
  raw: unknown,
  previous?: Contract,
  approved: string[] = [],
): Contract {
  const explicit = raw !== undefined;
  if (explicit && (!raw || typeof raw !== 'object' || Array.isArray(raw)))
    throw new Error('Expected a JSON object mapping operation IDs to rules');
  const rules = (raw ?? {}) as Policy;
  const restricted = previous?.operations.some((op) => !!op.access);
  for (const id of [...Object.keys(rules), ...approved]) {
    if (!next.operations.some((op) => op.id === id))
      throw new Error('Unknown operation in policy or approval: ' + id);
  }
  const pending: string[] = [];
  const operations = next.operations.map((o) => {
    const old = previous?.operations.find((p) => p.id === o.id);
    const op = old?.access ? { ...o, access: old.access } : o;
    const rule = Object.hasOwn(rules, op.id)
      ? rules[op.id]
      : explicit || (!old && restricted)
        ? { mode: 'deny' as const }
        : undefined;
    if (rule !== undefined && (!rule || typeof rule !== 'object' || Array.isArray(rule)))
      throw new Error('Invalid policy for ' + op.id);
    if (previous && op.method !== 'GET' && changedRoute(old, op) && !approved.includes(op.id))
      pending.push(op.id);
    if (op.method !== 'GET' && op.access?.mode === 'allow')
      op.access = { ...op.access, mode: 'confirm' };
    if (!rule && !op.access) return op;
    return { ...op, access: access(op, rule) };
  });
  if (pending.length)
    throw new Error(
      'Review new or changed write routes, then repeat with --approve-writes ' + pending.join(','),
    );
  return { ...next, operations };
}
