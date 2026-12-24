import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { realpathSync, writeFileSync } from 'node:fs';
import type { Contract } from './model.js';
import { clientIds, clientConfig } from './clients.js';

export function outputConfig(
  contract: Contract,
  client: string,
  dir: string,
  node = process.execPath,
  write?: string,
) {
  const config = clientConfig(client, contract, realpathSync(dir), node);
  if (!write) {
    process.stdout.write(config);
    return;
  }
  writeFileSync(write, config, { flag: 'wx', mode: 0o600 });
  console.log('Created ' + write);
}
export async function setup(contract: Contract, args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      node: { type: 'string' },
      write: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !positionals.length) {
    console.log(
      'node setup.cjs <client> [--node /absolute/path] [--write new-file]\n' +
        clientIds.join(' | ') +
        '\nPreview mode. Merge the generated entry with your existing client configuration.',
    );
    return;
  }
  if (positionals.length !== 1) throw new Error('Specify a single client');
  outputConfig(contract, positionals[0], resolve(__dirname, '../../..'), values.node, values.write);
}
