import { version as toolforgeVersion } from '../package.json';
import { access, applyPolicy, enabled, scoped } from './policy.js';
import { outputConfig } from './setup.js';
import { clientIds } from './clients.js';
import { studio } from './studio.js';
import { Command } from 'commander';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile } from './spec.js';
import { generate, load } from './generate.js';
import { verify } from './verify.js';
import { check } from './check.js';
import { preview, type Contract } from './model.js';

const program = new Command()
  .name('toolforge')
  .version(toolforgeVersion)
  .description(
    'Build a portable CLI, MCP server and Agent Skill. Verify calls before an API upgrade.',
  )
  .showHelpAfterError();
const log = (value: unknown) => console.log(JSON.stringify(value, null, 2));
function command(name: string, description: string, out = 'generated') {
  return program
    .command(name)
    .description(description)
    .option('-o, --out <dir>', 'bundle directory', out)
    .option('--json', 'print a machine-readable report');
}

function showChecks(result: ReturnType<typeof check>) {
  console.log(`API ${result.before} → ${result.after}`);
  for (const f of result.findings)
    console.log(`  ${f.kind.toUpperCase()}  ${f.operation}  ${f.detail}`);
  for (const r of result.replay.filter((x) => !x.ok)) {
    console.log(`  FAIL  ${r.operation}  ${r.source}  ${r.problem}`);
    if (r.fix) {
      console.log('        CLI    supply ' + r.fix.cli.join(' '));
      console.log(
        '        MCP    supply ' +
          r.fix.mcp.map((x) => x.argument + ' (' + x.type + ')').join(', '),
      );
      console.log('        Skill  review ' + r.fix.skill);
    }
  }
  for (const skipped of result.skipped) console.log('  SKIP  ' + skipped);
  console.log(
    `${result.replay.filter((r) => r.ok).length}/${result.replay.length} old examples still match. ${result.ok ? 'Compatible.' : 'Review before regenerating.'}`,
  );
}
function showTests(test: Awaited<ReturnType<typeof verify>>) {
  for (const r of test.results)
    console.log(
      `  ${r.ok ? 'PASS' : 'FAIL'}  ${r.operation}  ${r.problem ?? (r.verified?.join(' + ') || 'No enabled targets')}`,
    );
  console.log(
    `${test.results.filter((r) => r.ok).length}/${test.results.length} preview cases passed for ${test.tools} tools.`,
  );
}

command(
  'generate <spec>',
  'Compile OpenAPI 3.0/3.1, Swagger 2.0 or a cURL command (use - for stdin)',
)
  .option('-n, --name <slug>', 'skill name and MCP server name')
  .option('--policy <file>', 'JSON rules keyed by operation ID. Omitted operations are disabled.')
  .option('--approve-writes <ids>', 'explicitly approve new or changed write routes on upgrade')
  .option('--only <ids>', 'comma-separated kebab-case operation names')
  .action((spec, opts) => {
    const existing = existsSync(join(opts.out, '.toolforge.json')) ? load(opts.out) : undefined;
    const only = opts.only?.split(',').map((s: string) => s.trim()) ?? existing?.state.only ?? [];
    const parsed = compile(spec, opts.name ?? existing?.state.name, only);
    const { skipped } = parsed;
    const contract = applyPolicy(
      parsed.contract,
      opts.policy ? JSON.parse(readFileSync(opts.policy, 'utf8')) : undefined,
      existing?.contract,
      opts.approveWrites?.split(',').map((s: string) => s.trim()),
    );
    const summary = generate(opts.out, contract, only);
    if (opts.json)
      return log({
        ...summary,
        skipped,
        format: parsed.format,
        channels: Object.fromEntries(
          (['mcp', 'cli', 'skill'] as const).map((k) => [
            k,
            scoped(contract, k).operations.map((o) => o.id),
          ]),
        ),
      });
    console.log(
      `Generated ${summary.name} in ${summary.directory} · ${summary.filesUpdated} files changed`,
    );
    for (const op of contract.operations)
      console.log(
        '  ' +
          op.method.padEnd(7) +
          op.id +
          '  ' +
          op.path +
          '  [' +
          (['mcp', 'cli', 'skill'] as const).filter((k) => enabled(op, k)).join(', ') +
          '] ' +
          access(op).mode,
      );
    for (const line of skipped) console.log('  SKIP  ' + line);
    console.log(
      '  CLI   cli.cjs\n  MCP   mcp.cjs (stdio)\n  Skill skills/' + summary.name + '/SKILL.md',
    );
    console.log('  Edit local rules in ' + summary.rules);
  });
command('check <spec>', 'Compare a new specification against a bundle without modifying it')
  .option('--cases <path>', 'JSON file of additional calls to replay')
  .action((spec, opts) => {
    const report = check(opts.out, spec, opts.cases);
    if (opts.json) log(report);
    else showChecks(report);
    if (!report.ok) process.exitCode = 2;
  });
command('test', 'Check generated CLI, Skill script and MCP stdio previews')
  .option('--cases <path>', 'JSON file of additional calls and expected requests')
  .action(async (opts) => {
    const test = await verify(opts.out, opts.cases);
    if (opts.json) log(test);
    else showTests(test);
    if (!test.ok) process.exitCode = 1;
  });

function stock(c: Contract) {
  const op = c.operations.find((op) => op.id === 'get-stock')!;
  return preview(op, { sku: 'A001', warehouse: 'WH01', 'x-tenant-id': 'T01' });
}
command(
  'demo',
  'Generate an inventory bundle, test it and show an expected v2 incompatibility',
  'demo',
).action(async (opts) => {
  const fixture = (file: string) => resolve(__dirname, '../examples', file);
  const { contract, skipped } = compile(fixture('erp-v1.json'), 'erp');
  if (existsSync(join(opts.out, '.toolforge.json'))) {
    const prev = load(opts.out);
    const old = { ...contract, operations: contract.operations.filter((o) => o.method === 'GET') };
    if (![contract, old].some((c) => JSON.stringify(prev.contract) === JSON.stringify(c))) {
      throw new Error('Demo will not replace a different bundle. Choose another --out directory.');
    }
  }
  const bundle = generate(
    opts.out,
    contract,
    [],
    '# Warehouse selection\n\nIf several warehouses match, ask which warehouse to use. Never select one silently.\n',
  );
  const tested = await verify(opts.out, fixture('inventory-cases.json'));
  const upgrade = check(opts.out, fixture('erp-v2.json'), fixture('inventory-cases.json'));
  const request = stock(contract);
  const ok =
    tested.ok &&
    !upgrade.ok &&
    upgrade.replay.some((r) => !r.ok && r.problem?.includes('warehouse'));
  if (opts.json) log({ ok, bundle, skipped, request, tested, upgrade });
  else {
    console.log(
      `ToolForge · Offline inventory demo\n\n1  Built ${bundle.operations.length} tools in ${bundle.directory}`,
    );
    if (skipped.length) console.log('   ' + skipped.join(', ') + ' excluded\n');
    console.log('2  Inventory preview');
    log(request);
    showTests(tested);
    console.log('\n3  Expected upgrade failure · v1 output is unchanged');
    showChecks(upgrade);
    if (ok)
      console.log('\nDemo passed. Supply --warehouse for v2. Local rules stay in ' + bundle.rules);
  }
  if (!ok) process.exitCode = 1;
});
program
  .command('client <id>')
  .description('Print a preview-mode MCP configuration for ' + clientIds.join(', '))
  .option('-o, --out <dir>', 'bundle directory', 'generated')
  .option('--node <path>', 'Node executable path', process.execPath)
  .option('--write <path>', 'create a new config file without overwriting existing files')
  .action((id, opts) => outputConfig(load(opts.out).contract, id, opts.out, opts.node, opts.write));

program
  .command('studio')
  .alias('ui')
  .option('--no-open', 'do not launch the default browser')
  .description('Serve Studio on loopback with an in-memory inventory API')
  .option('-p, --port <port>', 'local HTTP port, 0 for automatic', '4173')
  .option('--upstream <url>', 'optional fixed trusted API root for same-origin debugging')
  .action((opts) => studio(opts.port, opts.upstream, Boolean(opts.open && process.stdout.isTTY)));
program.parseAsync().catch((e) => {
  console.error('ToolForge: ' + e.message);
  process.exitCode = 1;
});
