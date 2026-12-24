/** The public model is shared by code generation, the CLI, MCP and compatibility checks. */
import { inRange, numberSample, bodySample, checkBody, type Body, type Value } from './body.js';
export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type Method = (typeof methods)[number];
export type Scalar = string | number | boolean;
export interface Param {
  name: string;
  key: string;
  location: 'path' | 'query' | 'header';
  type: 'string' | 'number' | 'integer' | 'boolean';
  required: boolean;
  choices?: Scalar[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
}
export interface Operation {
  access?: import('./policy.js').Access;
  method: Method;
  body?: Body;
  id: string;
  path: string;
  params: Param[];
  bearer: boolean;
  apiKey?: string;
}
export interface Contract {
  format: 1;
  name: string;
  version: string;
  operations: Operation[];
}
export interface Preview {
  method: Method;
  body?: Value;
  path: string;
  headers: Record<string, string>;
  bearer: boolean;
  apiKey?: string;
}
export interface Example {
  operation: string;
  input: Record<string, Value>;
  expected?: Preview;
}

export function slug(value: string): string {
  return value
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

export function checkName(value: string) {
  if (
    !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(value) ||
    value.length > 63 ||
    ['help', 'live', 'version', 'constructor', 'prototype', 'to-string'].includes(value)
  ) {
    throw new Error(
      `Invalid or reserved name "${value}". Use a short lowercase kebab-case identifier.`,
    );
  }
  return value;
}

export function validate(param: Param, value: unknown): asserts value is Scalar {
  const problem = (reason: string): never => {
    throw new Error(`${param.key}: ${reason}`);
  };
  if (param.type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== param.type) {
    problem(`expected ${param.type}`);
  }
  if (typeof value === 'string') {
    if (/[\0\r\n]/.test(value)) problem('control character');
    if (param.location === 'path' && ['', '.', '..'].includes(value))
      problem('invalid path segment');
    if (param.location === 'header' && (/[^\x20-\x7e]/.test(value) || value !== value.trim())) {
      problem('headers require printable ASCII without outer whitespace');
    }
    const length = Array.from(value).length;
    if (length < (param.minLength ?? 0) || length > (param.maxLength ?? Infinity))
      problem('length outside range');
  }
  if (typeof value === 'number' && !inRange(value, param)) {
    problem('number outside range');
  }
  if (param.choices && !param.choices.includes(value as Scalar)) problem('not an allowed value');
}

export function fromFlag(param: Param, value: string): Scalar {
  let result: Scalar = value;
  if (param.type === 'boolean' && ['true', 'false'].includes(value)) result = value === 'true';
  if (
    ['number', 'integer'].includes(param.type) &&
    /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(value)
  ) {
    result = Number(value);
  }
  validate(param, result);
  return result;
}

export function preview(op: Operation, input: Record<string, unknown>): Preview {
  for (const key of Object.keys(input)) {
    if (key === 'body' && op.body) continue;
    if (!op.params.some((p) => p.key === key)) throw new Error(`Unknown argument ${key}`);
  }
  let path = op.path;
  const query = new URLSearchParams();
  const headers: Record<string, string> = {};
  for (const p of op.params) {
    if (!Object.hasOwn(input, p.key)) {
      if (p.required) throw new Error(`Missing required argument ${p.key}`);
      continue;
    }
    const value = input[p.key];
    validate(p, value);
    const text = String(value);
    if (p.location === 'path') path = path.replaceAll(`{${p.name}}`, encodeURIComponent(text));
    if (p.location === 'query') query.append(p.name, text);
    if (p.location === 'header') headers[p.name] = text;
  }
  if (query.size) path += '?' + query.toString();
  const output: Preview = { method: op.method ?? 'GET', path, headers, bearer: op.bearer };
  if (op.apiKey) output.apiKey = op.apiKey;
  if (op.body) {
    if (Object.hasOwn(input, 'body')) {
      checkBody(op.body.schema, input.body);
      output.body = input.body;
      headers['Content-Type'] = op.body.media;
    } else if (op.body.required) throw new Error('Missing required argument body');
  }
  return output;
}

export function example(op: Operation): Example {
  const input: Record<string, Value> = {};
  for (const p of op.params.filter((p) => p.required)) {
    let value: Scalar = p.type === 'string' ? 'demo' : p.type === 'boolean' ? true : 1;
    if (typeof value === 'string')
      value = value.padEnd(p.minLength ?? 0, 'x').slice(0, p.maxLength);
    if (typeof value === 'number') {
      value = numberSample(p);
    }
    input[p.key] = p.choices?.[0] ?? value;
  }
  if (op.body?.required) input.body = bodySample(op.body.schema);
  return { operation: op.id, input, expected: preview(op, input) };
}

export function argvFor(row: Example) {
  return [
    row.operation,
    ...Object.entries(row.input).map(
      ([key, value]) => `--${key}=${key === 'body' ? JSON.stringify(value) : value}`,
    ),
  ];
}
