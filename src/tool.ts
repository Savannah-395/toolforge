import { access } from './policy.js';
import { bodySchema } from './body.js';
import type { Operation, Param } from './model.js';
function schema(p: Param) {
  return {
    type: p.type,
    description: `${p.location} parameter ${p.name}`,
    enum: p.choices,
    minimum: p.minimum,
    maximum: p.maximum,
    exclusiveMinimum: p.exclusiveMinimum,
    exclusiveMaximum: p.exclusiveMaximum,
    minLength: p.minLength,
    maxLength: p.maxLength,
  };
}

export function describe(op: Operation, live = false, allowWrites = false) {
  const write = op.method !== 'GET';
  const mode = access(op).mode;
  const blocked = mode === 'preview' || (write && !allowWrites);
  const props: Record<string, unknown> = Object.fromEntries(
    op.params.map((p) => [p.key, schema(p)]),
  );
  const required = op.params.filter((p) => p.required).map((p) => p.key);
  if (op.body) {
    props.body = bodySchema(op.body.schema);
    if (op.body.required) required.push('body');
  }
  if (live && !blocked && mode === 'confirm') {
    props.confirm = {
      type: 'boolean',
      const: true,
      description: 'Only after explicit approval of this exact mutation.',
    };
    required.push('confirm');
  }
  return {
    name: op.id,
    description: `${live ? (blocked ? 'Disabled ' : '') : 'Preview '}${op.method} ${op.path} (${op.id.replaceAll('-', ' ')})`,
    annotations: { readOnlyHint: !write, destructiveHint: write, openWorldHint: live && !blocked },
    inputSchema: {
      type: 'object' as const,
      additionalProperties: false,
      properties: props,
      required,
    },
  };
}
