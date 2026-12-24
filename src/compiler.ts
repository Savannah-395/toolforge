import { curlInput, isCurl } from './curl.js';
import { bodySample, resolveSchema, type Body } from './body.js';
import { methods, type Method } from './model.js';
import { parseDocument } from 'yaml';
import {
  checkName,
  example,
  slug,
  validate,
  type Contract,
  type Param,
  type Operation,
} from './model.js';

type Obj = Record<string, any>;
function object(x: unknown): Obj {
  if (!x || Array.isArray(x) || typeof x !== 'object')
    throw new Error('Expected an object in OpenAPI document');
  return x as Obj;
}

function deref(root: Obj, raw: unknown): Obj {
  let value = object(raw);
  const seen = new Set<string>();
  while (Object.hasOwn(value, '$ref')) {
    if (
      root.openapi?.startsWith('3.1.') &&
      Object.keys(value).some(
        (k) =>
          ![
            '$ref',
            'description',
            'summary',
            'title',
            'examples',
            'example',
            'deprecated',
          ].includes(k),
      )
    )
      throw new Error('Unsupported constraints next to $ref');
    const ref = value.$ref;
    if (typeof ref !== 'string' || !ref.startsWith('#/') || seen.has(ref)) {
      throw new Error('Only acyclic local JSON Pointer references are supported');
    }
    seen.add(ref);
    value = root;
    for (const part of ref.slice(2).split('/')) {
      const key = decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~');
      if (!Object.hasOwn(value, key)) throw new Error(`Unresolved reference ${ref}`);
      value = object(value[key]);
    }
  }
  return value;
}

function schemaFor(root: Obj, raw: unknown): Obj {
  if (raw === true && root.openapi?.startsWith('3.1.')) return {};
  let schema = deref(root, raw);
  if (root.swagger || !root.openapi.startsWith('3.1.')) {
    const out = { ...schema };
    if (root.swagger && out['x-nullable'] === true) out.nullable = true;
    for (const [exclusive, inclusive] of [
      ['exclusiveMinimum', 'minimum'],
      ['exclusiveMaximum', 'maximum'],
    ]) {
      if (out[exclusive] === undefined) continue;
      if (out[exclusive] === false) delete out[exclusive];
      else if (out[exclusive] === true && Number.isFinite(out[inclusive]))
        out[exclusive] = out[inclusive];
      else throw new Error('Invalid ' + exclusive);
    }
    return out;
  }
  let nullBranch = false;
  const branches = schema.anyOf ?? schema.oneOf;
  if (
    Array.isArray(branches) &&
    branches.length === 2 &&
    branches.some((b) => b?.type === 'null')
  ) {
    const rest = branches.find((b) => b?.type !== 'null');
    if (
      Object.keys(schema).some(
        (k) =>
          ![
            'oneOf',
            'anyOf',
            'description',
            'title',
            'example',
            'examples',
            'default',
            'readOnly',
            'writeOnly',
          ].includes(k),
      )
    )
      throw new Error('Unsupported nullable combination');
    nullBranch = true;
    schema = { ...deref(root, rest), nullable: true, readOnly: schema.readOnly };
  }
  if (Array.isArray(schema.type)) {
    const nonNull = schema.type.filter((v: unknown) => v !== 'null');
    if (nonNull.length !== 1 || schema.type.length > 2)
      throw new Error('Only nullable type unions are supported');
    schema = { ...schema, type: nonNull[0], nullable: schema.type.includes('null') };
  }
  if (Object.hasOwn(schema, 'const')) {
    if (schema.enum !== undefined || !['string', 'boolean', 'number'].includes(typeof schema.const))
      throw new Error('Expected a single scalar const');
    schema = {
      ...schema,
      enum: [schema.const],
      type: schema.type ?? typeof schema.const,
      nullable: false,
    };
  }
  if (Array.isArray(schema.enum)) {
    schema = {
      ...schema,
      nullable: (schema.nullable || !schema.type) && schema.enum.includes(null),
      enum: schema.enum.filter((v: unknown) => v !== null),
    };
  }
  for (const k of [
    'prefixItems',
    'contains',
    'if',
    'then',
    'else',
    'patternProperties',
    'propertyNames',
    'dependentRequired',
    'dependentSchemas',
    'unevaluatedProperties',
    'unevaluatedItems',
    '$dynamicRef',
    '$id',
  ]) {
    if (Object.hasOwn(schema, k)) throw new Error('Unsupported JSON Schema keyword ' + k);
  }
  return nullBranch ? { ...schema, nullable: true } : schema;
}
function parameter(root: Obj, raw: Obj): Param {
  const { name, in: location, required = false } = raw;
  if (
    typeof name !== 'string' ||
    !/^[A-Za-z0-9_.-]+$/.test(name) ||
    !['header', 'path', 'query'].includes(location) ||
    typeof required !== 'boolean'
  ) {
    throw new Error('Expected a named path, query or header parameter');
  }
  if (name === '__proto__') throw new Error('Reserved parameter name');
  if (location === 'path' && !required) throw new Error(`Path parameter ${name} must be required`);
  if (location === 'header' && !/^[\w-]+$/.test(name)) throw new Error('Unsupported header name');
  if (
    location === 'header' &&
    /^(authorization|proxy-.*|host|cookie|set-cookie|connection|content-length|transfer-encoding|upgrade|expect|trailer|te|keep-alive|sec-.*|origin|forwarded|x-forwarded-.*|x-http-method.*|x-method-override|x-original-url|x-rewrite-url)$/i.test(
      name,
    )
  ) {
    throw new Error(`Reserved HTTP header ${name}`);
  }
  if (
    raw.allowReserved ||
    (raw.style && raw.style !== (location === 'query' ? 'form' : 'simple'))
  ) {
    throw new Error(`Unsupported serialization for ${name}`);
  }
  const schema = schemaFor(root, raw.schema);
  if (!['string', 'integer', 'number', 'boolean'].includes(schema.type))
    throw new Error(`Unsupported type for ${name}`);
  for (const k of ['allOf', 'anyOf', 'oneOf', 'not', 'pattern', 'multipleOf', 'nullable']) {
    if (k === 'nullable' && !required) continue;
    if (schema[k] !== undefined && schema[k] !== false)
      throw new Error(`Unsupported ${k} for ${name}`);
  }
  const p: Param = { name, key: checkName(slug(name)), location, type: schema.type, required };
  for (const key of [
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'minLength',
    'maxLength',
  ] as const) {
    if (schema[key] === undefined) continue;
    const n = schema[key];
    if (
      !Number.isFinite(n) ||
      (key.endsWith('Length') && (!Number.isInteger(n) || n < 0 || n > 65536))
    ) {
      throw new Error(`Invalid ${key} on ${name}`);
    }
    p[key] = n;
  }
  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum) || !schema.enum.length) throw new Error('Invalid enum');
    for (const v of schema.enum) validate(p, v);
    p.choices = schema.enum;
  }
  return p;
}

function auth(root: Obj, op: Obj): { bearer: boolean; apiKey?: string } {
  const security = op.security ?? root.security ?? [];
  if (Array.isArray(security) && !security.length) return { bearer: false };
  if (Array.isArray(security) && security.length === 1) {
    const keys = Object.keys(object(security[0]));
    if (!keys.length) return { bearer: false };
    if (keys.length === 1) {
      const scheme = deref(
        root,
        (root.swagger ? root.securityDefinitions : root.components?.securitySchemes)?.[keys[0]],
      );
      if (scheme.type === 'http' && String(scheme.scheme).toLowerCase() === 'bearer')
        return { bearer: true };
      if (scheme.type === 'apiKey' && scheme.in === 'header' && typeof scheme.name === 'string') {
        parameter(root, { name: scheme.name, in: 'header', schema: { type: 'string' } });
        if (scheme.name.toLowerCase() === 'content-type') throw new Error('Invalid API key header');
        return { bearer: false, apiKey: scheme.name };
      }
    }
  }
  throw new Error('Only HTTP bearer and a single header API key are supported');
}

function compileBody(root: Obj, raw: unknown): Body {
  const spec = deref(root, raw);
  const content = object(spec.content);
  const media =
    Object.keys(content).find((k) => k === 'application/json') ??
    Object.keys(content).find((k) => /^application\/[a-z0-9.+-]+\+json$/i.test(k));
  if (!media) throw new Error('Only JSON request bodies are supported');
  if (spec.required !== undefined && typeof spec.required !== 'boolean')
    throw new Error('Invalid requestBody.required');
  return {
    media,
    required: spec.required === true,
    schema: resolveSchema(object(content[media]).schema ?? {}, (s) => schemaFor(root, s)),
  };
}
function compileOperation(root: Obj, path: string, item: Obj, method: Method): Operation {
  if (
    !/^\/(?!\/)[A-Za-z0-9_./{}:~-]*$/.test(path) ||
    path.split('/').some((s) => s === '..' || s === '.') ||
    /[{}]/.test(path.replace(/{[\w.-]+}/g, ''))
  ) {
    throw new Error('Invalid or unsupported path');
  }
  const op = object(item[method.toLowerCase()]);
  if ((method === 'GET' && op.requestBody) || op.servers || item.servers)
    throw new Error('GET body or operation-level server override unsupported');
  const id = checkName(slug(op.operationId ?? `${method.toLowerCase()}-${path}`));
  const keys = new Set<string>();
  const raw = new Map<string, Obj>();
  for (const params of [item.parameters ?? [], op.parameters ?? []]) {
    if (!Array.isArray(params)) throw new Error('Expected a parameter array');
    const layer = new Set<string>();
    for (const ref of params) {
      const p = deref(root, ref);
      const key = p.in + ':' + (p.in === 'header' ? String(p.name).toLowerCase() : p.name);
      if (layer.has(key)) throw new Error(`Duplicate parameter ${key}`);
      layer.add(key);
      raw.set(key, p);
    }
  }
  let requestBody = op.requestBody;
  const params: Param[] = [];
  for (const p of raw.values()) {
    if (root.swagger && p.in === 'body') {
      if (requestBody || method === 'GET' || !p.schema)
        throw new Error('Invalid or duplicate Swagger body parameter');
      const media = op.consumes ?? root.consumes ?? ['application/json'];
      if (!Array.isArray(media)) throw new Error('Invalid Swagger consumes');
      requestBody = {
        required: p.required,
        content: Object.fromEntries(media.map((type) => [type, { schema: p.schema }])),
      };
    } else if (root.swagger) {
      if (p.in === 'formData') throw new Error('Swagger formData is not supported');
      params.push(parameter(root, { ...p, schema: p }));
    } else params.push(parameter(root, p));
  }
  const placeholders = new Set([...path.matchAll(/{([\w.-]+)}/g)].map((m) => m[1]));
  for (const p of params) {
    if (keys.has(p.key)) throw new Error(`Ambiguous argument name ${p.key}`);
    keys.add(p.key);
    if (p.location === 'path' && !placeholders.delete(p.name))
      throw new Error(`Unused path parameter ${p.name}`);
  }
  if (placeholders.size)
    throw new Error(`Undeclared path parameter ${[...placeholders].join(', ')}`);
  const result: Operation = { id, path, params, ...auth(root, op), method };
  if (
    result.apiKey &&
    params.some(
      (p) => p.location === 'header' && p.name.toLowerCase() === result.apiKey!.toLowerCase(),
    )
  )
    throw new Error('Duplicate API key header');
  if (requestBody) {
    result.body = compileBody(root, requestBody);
    // Optional bodies also have a generated example in the inspector.
    if (!result.body.required) bodySample(result.body.schema);
  }
  if (
    params.some(
      (p) =>
        ['confirm', 'body'].includes(p.key) ||
        (p.location === 'header' && p.key === 'content-type' && result.body),
    )
  )
    throw new Error('Reserved parameter name: body, confirm or Content-Type');
  example(result);
  return result;
}

export function compileText(
  text: string,
  name?: string,
  only?: string[],
  comparing = false,
  tolerant = false,
) {
  if (new TextEncoder().encode(text).length > 8 * 1024 * 1024)
    throw new Error('Input exceeds 8 MiB');
  const details: Record<string, string> = {};
  const curl = isCurl(text) ? curlInput(text) : undefined;
  const doc = parseDocument(curl?.source ?? text, { schema: 'core', prettyErrors: false });
  if (doc.errors.length) throw doc.errors[0];
  const root = object(doc.toJS({ maxAliasCount: 50 }));
  const legacy = String(root.swagger) === '2.0';
  if (
    legacy
      ? root.openapi !== undefined
      : root.swagger !== undefined ||
        typeof root.openapi !== 'string' ||
        !/^3\.[01]\.\d+$/.test(root.openapi)
  )
    throw new Error('Expected OpenAPI 3.0.x / 3.1.x, Swagger 2.0 or cURL');
  const prefix = legacy ? (root.basePath ?? '/') : '/';
  if (typeof prefix !== 'string' || !/^\/(?!\/)/.test(prefix) || /[{}]/.test(prefix))
    throw new Error('Invalid Swagger basePath');
  const contract: Contract = {
    format: 1,
    name: checkName(name ?? slug(String(root.info?.title ?? 'api'))),
    version: String(root.info?.version ?? 'unknown'),
    operations: [],
  };
  const skipped: string[] = [];
  const selected = new Set(only);
  const ids = new Set<string>();
  for (const [path, raw] of Object.entries(object(root.paths))) {
    if (path.startsWith('x-')) continue;
    const item = deref(root, raw);
    for (const other of ['head', 'options', 'trace']) {
      if (Object.hasOwn(item, other))
        skipped.push(other.toUpperCase() + ' ' + path + ' (unsupported method)');
    }
    for (const method of methods) {
      const verb = method.toLowerCase();
      if (!Object.hasOwn(item, verb)) continue;
      const rawOp = item[verb];
      const id = slug(String(rawOp?.operationId ?? `${verb}-${path}`));
      if (selected.size && !selected.has(id)) continue;
      try {
        if (!path.startsWith('/')) throw new Error('Invalid path');
        const op = compileOperation(root, prefix.replace(/\/$/, '') + path, item, method);
        if (ids.has(op.id)) throw new Error(`Duplicate normalized operation ID ${op.id}`);
        ids.add(op.id);
        contract.operations.push(op);
        details[op.id] = typeof rawOp.summary === 'string' ? rawOp.summary : op.id;
      } catch (error) {
        const message = `${method} ${path}: ${(error as Error).message}`;
        if (!tolerant) throw new Error(message);
        skipped.push(message);
      }
    }
  }
  for (const id of selected)
    if (!comparing && !ids.has(id)) throw new Error(`Selected operation missing: ${id}`);
  if (!comparing && !contract.operations.length) throw new Error('No selectable operations');
  return {
    contract,
    skipped,
    details,
    title: String(root.info?.title || contract.name),
    format: curl ? 'cURL' : legacy ? 'Swagger 2.0' : 'OpenAPI ' + root.openapi,
    curl,
  };
}
