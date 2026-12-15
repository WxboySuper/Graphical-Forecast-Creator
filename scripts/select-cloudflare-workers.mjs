import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('../cloudflare/workers.json', import.meta.url), 'utf8'));
const globRegex = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('**', '\u0000').replaceAll('*', '[^/]*').replaceAll('\u0000', '.*')}$`);

export function selectWorkers(target, changedPaths, selection = 'changed') {
  assert.ok(['beta', 'production'].includes(target), `Unsupported target: ${target}`);
  const eligible = manifest.workers.filter((worker) => worker.targets.includes(target) && worker.deployPath === 'deploy-workers');
  if (selection === 'all') return eligible;
  if (selection !== 'changed') return eligible.filter((worker) => worker.name === `gfc-${selection}` || worker.name === selection);
  return eligible.filter((worker) => changedPaths.some((path) => worker.watchPaths.some((pattern) => globRegex(pattern).test(path))));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , target, baseline, source, selection = 'changed'] = process.argv;
  if (!target || !baseline || !source) throw new Error('Usage: node scripts/select-cloudflare-workers.mjs <target> <baseline-sha> <source-sha> [changed|all|worker-name]');
  const changedPaths = execFileSync('git', ['diff', '--name-only', `${baseline}...${source}`], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
  process.stdout.write(`workers=${JSON.stringify(selectWorkers(target, changedPaths, selection))}\n`);
  process.stdout.write(`wrangler_version=${manifest.wranglerVersion}\n`);
}
