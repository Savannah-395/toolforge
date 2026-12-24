import type { Contract } from './model.js';
type Finding = { operation: string; kind: 'breaking' | 'review' | 'added'; detail: string };
export function changes(before: Contract, after: Contract): Finding[] {
  const findings: Finding[] = [];
  for (const a of before.operations) {
    const b = after.operations.find((op) => op.id === a.id);
    function add(detail: string, kind: Finding['kind'] = 'breaking') {
      findings.push({ operation: a.id, kind, detail });
    }
    if (!b) {
      add('operation removed or renamed');
      continue;
    }
    if (a.method !== b.method) add(`method changed from ${a.method} to ${b.method}`);
    if (JSON.stringify(a.body) !== JSON.stringify(b.body))
      add(
        'JSON request body changed',
        b.body?.required && !a.body?.required ? 'breaking' : 'review',
      );
    if (a.path !== b.path) add(`path changed from ${a.path} to ${b.path}`);
    if (a.bearer !== b.bearer || a.apiKey !== b.apiKey) add('authentication changed');
    for (const old of a.params) {
      const next = b.params.find((p) => p.key === old.key);
      if (!next) {
        add(`--${old.key} removed or renamed`);
        continue;
      }
      if (old.name !== next.name || old.location !== next.location)
        add(`--${old.key} wire name or location changed`);
      if (old.type !== next.type) add(`--${old.key} type changed to ${next.type}`);
      if (old.required !== next.required)
        add(
          `--${old.key} is now ${next.required ? 'required' : 'optional'}`,
          next.required ? 'breaking' : 'review',
        );
      for (const attr of [
        'choices',
        'minimum',
        'maximum',
        'exclusiveMinimum',
        'exclusiveMaximum',
        'minLength',
        'maxLength',
      ] as const) {
        if (JSON.stringify(old[attr]) !== JSON.stringify(next[attr]))
          add(`--${old.key} ${attr} changed`, 'review');
      }
    }
    for (const p of b.params)
      if (!a.params.some((x) => x.key === p.key)) {
        add(
          `new ${p.required ? 'required' : 'optional'} flag --${p.key}`,
          p.required ? 'breaking' : 'added',
        );
      }
  }
  for (const b of after.operations)
    if (!before.operations.some((a) => a.id === b.id)) {
      findings.push({
        operation: b.id,
        kind: b.method === 'GET' ? 'added' : 'review',
        detail:
          b.method === 'GET'
            ? 'new operation'
            : 'new write route requires approval: ' + b.method + ' ' + b.path,
      });
    }
  return findings;
}
