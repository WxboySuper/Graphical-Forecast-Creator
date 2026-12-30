import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const workflow = readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const step = workflow.split('\n        id: detect\n')[1]?.split('\n  quality:\n')[0] ?? '';
const script = (step.split('\n        run: |\n')[1] ?? '').replace(/^ {10}/gm, '');

// Runs the real detect step in an empty directory, where no beta tag exists, so an unblocked run proceeds.
const detect = (event, mode, onlyIfChanged = 'false', extra = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gfc-beta-mode-'));
  try {
    spawnSync('git', ['init', '-q'], { cwd: dir });
    const result = spawnSync('bash', ['-c', script], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: event,
        BETA_RELEASE_MODE: mode,
        ONLY_IF_CHANGED: onlyIfChanged,
        EXPLICIT_VERSION: '',
        DRY_RUN: 'false',
        GITHUB_OUTPUT: 'out',
        GITHUB_STEP_SUMMARY: 'summary',
        ...extra,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(path.join(dir, 'out'), 'utf8').trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('the detect step reads the BETA_RELEASE_MODE repository variable', () => {
  assert.match(step, /BETA_RELEASE_MODE: \$\{\{ vars\.BETA_RELEASE_MODE \}\}/);
});

test('scheduled betas run when the mode is unset or auto', () => {
  assert.equal(detect('schedule', ''), 'proceed=true');
  assert.equal(detect('schedule', 'auto'), 'proceed=true');
});

test('manual mode skips scheduled betas, and so does any unrecognised value', () => {
  assert.equal(detect('schedule', 'manual'), 'proceed=false');
  assert.equal(detect('schedule', 'Manul'), 'proceed=false');
});

test('a beta started by hand still runs in manual mode', () => {
  assert.equal(detect('workflow_dispatch', 'manual'), 'proceed=true');
});

// cloudflare/mesoscale-scheduler.mjs starts the six-hourly beta with workflow_dispatch and only_if_changed=true.
test('manual mode skips the beta the scheduler Worker dispatches', async () => {
  const { JOBS } = await import('../../cloudflare/mesoscale-scheduler.mjs');
  const job = Object.values(JOBS).flat().find((entry) => entry.workflow === 'release-beta.yml');
  assert.equal(detect('workflow_dispatch', 'manual', job.inputs.only_if_changed), 'proceed=false');
});

test('manual mode still allows a hand-started dry run or explicit version', () => {
  assert.equal(detect('workflow_dispatch', 'manual', 'true', { DRY_RUN: 'true' }), 'proceed=true');
  assert.equal(detect('workflow_dispatch', 'manual', 'true', { EXPLICIT_VERSION: '3.0.0-beta.99' }), 'proceed=true');
});
