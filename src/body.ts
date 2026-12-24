// JSON subset shared by the compiler, browser, CLI and MCP. No executable schema code.
export type Value = string | number | boolean | null | Value[] | { [k: string]: Value };
export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'integer' | 'number' | 'boolean';
  enum?: (string | boolean | number)[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  nullable?: boolean;
}
export interface Body {
  required: boolean;
  media: string;
  schema: JsonSchema;
}

type Numeric = Pick<
  JsonSchema,
  'type' | 'minimum' | 'maximum' | 'exclusiveMinimum' | 'exclusiveMaximum'
>;
export function inRange(n: number, s: Numeric) {
  return (
    Number.isFinite(n) &&
    n >= (s.minimum ?? -Infinity) &&
    n <= (s.maximum ?? Infinity) &&
    n > (s.exclusiveMinimum ?? -Infinity) &&
    n < (s.exclusiveMaximum ?? Infinity)
  );
}
export function numberSample(s: Numeric) {
  const lo = Math.max(s.minimum ?? -Infinity, s.exclusiveMinimum ?? -Infinity);
  const hi = Math.min(s.maximum ?? Infinity, s.exclusiveMaximum ?? Infinity);
  if (s.type === 'integer') {
    const start = lo === s.exclusiveMinimum ? Math.floor(lo) + 1 : Math.ceil(lo);
    const end = hi === s.exclusiveMaximum ? Math.ceil(hi) - 1 : Math.floor(hi);
    return Math.max(start, Math.min(1, end));
  }
  for (const candidate of [
    1,
    lo,
    hi,
    lo / 2 + hi / 2,
    lo + Math.max(1, Math.abs(lo) * Number.EPSILON),
    hi - Math.max(1, Math.abs(hi) * Number.EPSILON),
  ]) {
    if (inRange(candidate, s)) return candidate;
  }
  throw new Error('No example fits the numeric bounds');
}
export function resolveSchema(
  raw: unknown,
  resolve: (v: unknown) => Record<string, any>,
): JsonSchema {
  let visited = 0;
  function walk(value: unknown, depth: number): JsonSchema {
    if (++visited > 4096 || depth > 24)
      throw new Error('Request body schema is recursive or too large');
    const s = resolve(value);
    const type =
      s.type ??
      (s.properties || s.required || s.additionalProperties !== undefined
        ? 'object'
        : s.items
          ? 'array'
          : undefined);
    if (
      type !== undefined &&
      !['object', 'array', 'string', 'integer', 'number', 'boolean'].includes(type)
    )
      throw new Error('Unsupported request body type');
    for (const key of [
      'allOf',
      'oneOf',
      'anyOf',
      'not',
      'pattern',
      'multipleOf',
      'uniqueItems',
      'maxProperties',
      'minProperties',
    ]) {
      if (s[key] !== undefined && s[key] !== false)
        throw new Error('Unsupported request body keyword ' + key);
    }
    const out: JsonSchema = type ? { type } : {};
    if (s.nullable === true) out.nullable = true;
    if (s.enum !== undefined) {
      if (
        !Array.isArray(s.enum) ||
        !s.enum.length ||
        s.enum.some((x: unknown) => !['boolean', 'string', 'number'].includes(typeof x))
      )
        throw new Error('Expected scalar body enum');
      out.enum = s.enum;
    }
    for (const k of [
      'minimum',
      'maximum',
      'exclusiveMinimum',
      'exclusiveMaximum',
      'minItems',
      'maxItems',
      'minLength',
      'maxLength',
    ] as const) {
      if (s[k] === undefined) continue;
      const n = s[k];
      if (
        !Number.isFinite(n) ||
        (!['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'].includes(k) &&
          (!Number.isInteger(n) || n < 0))
      )
        throw new Error('Invalid body constraint ' + k);
      out[k] = n;
    }
    if (type === 'object') {
      const entries = Object.entries(s.properties ?? {}).filter(
        ([, v]) => resolve(v).readOnly !== true,
      );
      out.properties = Object.fromEntries(entries.map(([k, v]) => [k, walk(v, depth + 1)]));
      if (s.required !== undefined) {
        if (
          !Array.isArray(s.required) ||
          s.required.some(
            (k: unknown) => typeof k !== 'string' || !Object.hasOwn(s.properties ?? {}, k),
          )
        )
          throw new Error('Invalid required body fields');
        out.required = s.required.filter((k: string) => Object.hasOwn(out.properties!, k));
      }
      if (s.additionalProperties !== undefined)
        out.additionalProperties =
          typeof s.additionalProperties === 'boolean'
            ? s.additionalProperties
            : walk(s.additionalProperties, depth + 1);
    }
    if (type === 'array') out.items = walk(s.items ?? {}, depth + 1);
    return out;
  }
  return walk(raw, 0);
}

export function checkBody(
  schema: JsonSchema,
  value: unknown,
  path = 'body',
): asserts value is Value {
  const fail = (why: string): never => {
    throw new Error(path + ': ' + why);
  };
  if (value === null && schema.nullable) return;
  if (schema.enum && !schema.enum.some((v) => v === value)) fail('not an allowed value');
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return fail('expected object');
      for (const k of schema.required ?? [])
        if (!Object.hasOwn(value, k)) fail('missing required field ' + k);
      for (const [k, x] of Object.entries(value)) {
        const child = Object.hasOwn(schema.properties ?? {}, k)
          ? schema.properties![k]
          : schema.additionalProperties;
        if (child === false) fail('unexpected field ' + k);
        if (typeof child === 'object') checkBody(child, x, path + '.' + k);
      }
      break;
    }
    case 'array':
      if (!Array.isArray(value)) return fail('expected array');
      if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity))
        fail('array size outside range');
      value.forEach((x, i) => checkBody(schema.items ?? {}, x, path + '[' + i + ']'));
      break;
    case 'number':
    case 'integer':
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (schema.type === 'integer' && !Number.isSafeInteger(value))
      )
        return fail('expected ' + schema.type);
      if (!inRange(value, schema)) fail('number outside range');
      break;
    case 'string':
      if (typeof value !== 'string') return fail('expected string');
      if (
        [...value].length < (schema.minLength ?? 0) ||
        [...value].length > (schema.maxLength ?? Infinity)
      )
        fail('length outside range');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') fail('expected boolean');
  }
}

export function bodySample(schema: JsonSchema): Value {
  let budget = 65536;
  function sample(s: JsonSchema): Value {
    if (--budget < 0) throw new Error('Body example too large');
    if (s.enum) return s.enum[0];
    switch (s.type) {
      case 'object':
        return Object.fromEntries((s.required ?? []).map((k) => [k, sample(s.properties![k])]));
      case 'array': {
        const n = s.minItems ?? 0;
        if (n > budget) throw new Error('Array example too large');
        return Array.from({ length: n }, () => sample(s.items ?? {}));
      }
      case 'string': {
        const size = s.minLength ?? 0;
        budget -= size;
        if (budget < 0) throw new Error('String example too large');
        return 'demo'.padEnd(size, 'x').slice(0, s.maxLength);
      }
      case 'boolean':
        return true;
      case 'integer':
      case 'number':
        return numberSample(s);
      default:
        return {};
    }
  }
  const result = sample(schema);
  checkBody(schema, result);
  return result;
}

export function bodySchema(s: JsonSchema): Record<string, unknown> {
  const { nullable, properties, items, additionalProperties, ...rest } = s;
  const out: Record<string, unknown> = { ...rest };
  if (properties)
    out.properties = Object.fromEntries(
      Object.entries(properties).map(([k, v]) => [k, bodySchema(v)]),
    );
  if (items) out.items = bodySchema(items);
  if (additionalProperties !== undefined)
    out.additionalProperties =
      typeof additionalProperties === 'boolean'
        ? additionalProperties
        : bodySchema(additionalProperties);
  return nullable ? { anyOf: [out, { type: 'null' }] } : out;
}
