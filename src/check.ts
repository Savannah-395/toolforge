import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { load } from './generate.js';
import { compile } from './spec.js';
import { preview, type Example } from './model.js';

import { changes } from './diff.js';
export function userExamples(path?: string): Example[] {
  if (!path) return [];
  const rows = JSON.parse(readFileSync(path, 'utf8'));
  if (
    !Array.isArray(rows) ||
    rows.some(
      (r) =>
        !r ||
        typeof r.operation !== 'string' ||
        !r.input ||
        typeof r.input !== 'object' ||
        Array.isArray(r.input),
    )
  ) {
    throw new Error('Expected a JSON array of {operation, input, expected?} cases');
  }
  return rows;
}

export function check(dir: string, spec: string, cases?: string) {
  const { state, contract: before, rows, p } = load(dir);
  const { contract: after, skipped } = compile(spec, state.name, state.only, true);
  const findings = changes(before, after);
  const replay = [...rows, ...userExamples(cases)].map(({ operation, input, expected }, i) => {
    const source =
      i < rows.length
        ? (Object.hasOwn(state.files, 'examples.json') ? 'examples.json' : p.examples) +
          '#' +
          (i + 1)
        : cases + '#' + (i - rows.length + 1);
    const op = after.operations.find((op) => op.id === operation);
    let problem: string | undefined;
    try {
      if (!op) throw new Error('operation missing');
      const next = preview(op, input);
      const old = before.operations.find((op) => op.id === operation);
      const wanted = expected ?? (old && preview(old, input));
      if (wanted && !isDeepStrictEqual(wanted, next)) problem = 'request changed';
    } catch (e) {
      problem = (e as Error).message;
    }
    const missing = op?.params.filter((p) => p.required && !Object.hasOwn(input, p.key)) ?? [];
    const needsBody = op?.body?.required && !Object.hasOwn(input, 'body');
    const fix =
      missing.length || needsBody
        ? {
            cli: [
              ...missing.map((p) => '--' + p.key + '=<' + p.type + '>'),
              ...(needsBody ? ['--body=<json>'] : []),
            ],
            mcp: [
              ...missing.map((p) => ({ argument: p.key, type: p.type })),
              ...(needsBody ? [{ argument: 'body', type: 'json' }] : []),
            ],
            skill: p.commands + '#' + operation,
          }
        : undefined;
    return { operation, source, ok: !problem, problem, fix };
  });
  return {
    before: before.version,
    after: after.version,
    findings,
    replay,
    skipped,
    ok: replay.every((x) => x.ok) && findings.every((f) => f.kind === 'added'),
  };
}
