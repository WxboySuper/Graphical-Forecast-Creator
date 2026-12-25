import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const workflow = fs.readFileSync(new URL('../../.github/workflows/desktop-release.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** The shell script of the validate job, as the runner would execute it. */
const validateScript = () => {
  const block = workflow.split('- name: Check inputs')[1].split('\n  build:')[0].split('        run: |\n')[1];
  return block.split('\n').map((line) => line.slice(10)).join('\n');
};

const validate = (inputs) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-validate-'));
  try {
    return spawnSync('bash', ['-e', '-c', validateScript()], {
      encoding: 'utf8',
      cwd: directory,
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: 'output', ...inputs },
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
};

const v3Stable = { CHANNEL: 'stable', VERSION: '1.0.0', WEB_REF: 'stable/3.x', PUBLISH: 'true', CONFIRM_V3_STABLE: '' };

test('publishing stable/3.x to the stable channel needs the typed confirmation', () => {
  for (const CONFIRM_V3_STABLE of ['', 'yes']) {
    const result = validate({ ...v3Stable, CONFIRM_V3_STABLE });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /move-stable-to-v3/);
  }
  assert.equal(validate({ ...v3Stable, CONFIRM_V3_STABLE: 'move-stable-to-v3' }).status, 0);
});

test('other desktop runs need no confirmation', () => {
  assert.equal(validate({ ...v3Stable, PUBLISH: 'false' }).status, 0);
  assert.equal(validate({ ...v3Stable, WEB_REF: 'stable/2.x' }).status, 0);
  assert.equal(validate({ ...v3Stable, CHANNEL: 'beta', VERSION: '1.0.0-beta.1' }).status, 0);
});

test('the validate step receives the publish and confirmation inputs', () => {
  assert.match(workflow, /PUBLISH: \$\{\{ inputs\.publish \}\}/);
  assert.match(workflow, /CONFIRM_V3_STABLE: \$\{\{ inputs\.confirm_v3_stable \}\}/);
});

test('packaging passes the auth backend to prepare-web', () => {
  assert.match(workflow, /AUTH_BACKEND: \$\{\{ steps\.target\.outputs\.auth_backend \}\}[\s\S]*prepare-web\.mjs [^\n]*"\$AUTH_HOSTS" "\$AUTH_BACKEND"/);
});
