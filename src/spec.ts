import { readFileSync, statSync } from 'node:fs';
import { compileText } from './compiler.js';
export function compile(file: string, name?: string, only?: string[], comparing = false) {
  if (file !== '-' && statSync(file).size > 8 * 1024 * 1024) throw new Error('Input exceeds 8 MiB');
  const text = readFileSync(file === '-' ? 0 : file, 'utf8');
  return compileText(text, name, only, comparing);
}
