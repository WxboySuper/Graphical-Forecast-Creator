import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('../cloudflare/workers.json', import.meta.url), 'utf8'));
assert.ok(typeof manifest.productionD1BackupBucket === 'string' && manifest.productionD1BackupBucket, 'Production D1 backup bucket must be configured in the Worker manifest.');
/** Converts a manifest glob into a regular expression for matching changed paths. */
const globRegex = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('**', '\u0000').replaceAll('*', '[^/]*').replaceAll('\u0000', '.*')}$`);

/** Selects target Workers whose watched files changed, or which were selected manually. */
export function selectWorkers(target, changedPaths, selection = 'changed') {
  assert.ok(['beta', 'production'].includes(target), `Unsupported target: ${target}`);
  const eligible = manifest.workers.filter((worker) => worker.targets.includes(target) && worker.deployPath === 'deploy-workers');
  if (selection === 'all') return eligible;
  if (selection !== 'changed') {
    const selected = eligible.find((worker) => worker.name === `gfc-${selection}` || worker.name === selection);
    assert.ok(selected, `Unknown Worker selection: ${selection}`);
    return [selected];
  }
  return eligible.filter((worker) => changedPaths.some((path) => worker.watchPaths.some((pattern) => globRegex(pattern).test(path))));
}

/** Returns deploy selections with the watched paths that triggered each Worker. */
export function planWorkerDeployments(target, baselines, sourceSha, selection = 'changed') {
  assert.ok(['beta', 'production'].includes(target), `Unsupported target: ${target}`);
  const eligible = manifest.workers.filter((worker) => worker.targets.includes(target) && worker.deployPath === 'deploy-workers');
  if (selection === 'disabled') return [];
  if (selection === 'all') return eligible.map((worker) => ({ worker, reason: 'operator selected all eligible Workers', changedPaths: [] }));
  if (selection !== 'changed') {
    const worker = eligible.find(({ name }) => name === `gfc-${selection}` || name === selection);
    assert.ok(worker, `Unknown Worker selection: ${selection}`);
    return [{ worker, reason: `operator selected ${worker.name}`, changedPaths: [] }];
  }

  return eligible.flatMap((worker) => {
    const baseline = baselines[worker.name];
    if (!baseline) return [{ worker, reason: 'no successful deployment baseline is recorded', changedPaths: [] }];

    let changedPaths = [];
    try {
      changedPaths = execFileSync('git', ['diff', '--name-only', `${baseline}...${sourceSha}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).split(/\r?\n/).filter(Boolean);
    } catch {
      return [{ worker, reason: 'the previous deployment baseline is unavailable', changedPaths: [] }];
    }

    const matchedPaths = changedPaths.filter((path) => worker.watchPaths.some((pattern) => globRegex(pattern).test(path)));
    return matchedPaths.length
      ? [{ worker, reason: `watchPaths matched: ${matchedPaths.join(', ')}`, changedPaths: matchedPaths }]
      : [];
  });
}

/** Selects Workers against each one's last successfully deployed source commit. */
export function selectWorkersSince(target, baselines, sourceSha) {
  return planWorkerDeployments(target, baselines, sourceSha).map(({ worker }) => worker);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , target, baseline, source, selection = 'changed'] = process.argv;
  if (!target || !baseline || !source) throw new Error('Usage: node scripts/select-cloudflare-workers.mjs <target> <baseline-sha|@state.json> <source-sha> [changed|all|worker-name]');
  const selected = selection === 'changed' && baseline.startsWith('@')
    ? selectWorkersSince(target, JSON.parse(readFileSync(baseline.slice(1), 'utf8')), source)
    : selectWorkers(target, execFileSync('git', ['diff', '--name-only', `${baseline}...${source}`], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean), selection);
  process.stdout.write(`workers=${JSON.stringify(selected)}\n`);
  process.stdout.write(`wrangler_version=${manifest.wranglerVersion}\n`);
  process.stdout.write(`production_backup_bucket=${manifest.productionD1BackupBucket}\n`);
}
