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

test('beta runs use main and stable runs keep stable/2.x', () => {
  assert.equal(validate({ CHANNEL: 'stable', VERSION: '1.0.0', WEB_REF: 'stable/2.x', PUBLISH: 'true' }).status, 0);
  assert.equal(validate({ CHANNEL: 'beta', VERSION: '1.0.0-beta.1', WEB_REF: 'main', PUBLISH: 'false' }).status, 0);
  const rejected = validate({ CHANNEL: 'stable', VERSION: '1.0.0', WEB_REF: 'main', PUBLISH: 'true' });
  assert.equal(rejected.status, 1);
});

test('the workflow has no stable/3.x desktop publishing path', () => {
  assert.doesNotMatch(workflow, /stable\/3\.x|confirm_v3_stable|move-stable-to-v3/);
  assert.match(workflow, /PUBLISH: \$\{\{ inputs\.publish \}\}/);
});

test('unsigned macOS installers are built and published only for beta', () => {
  const buildJob = workflow.split('\n  build:')[1].split('\n  publish:')[0];
  const stepBlocks = buildJob.split(/(?= {6}- name: )/).slice(1);
  const betaOnly = /if: .*matrix\.name != 'macos'.*needs\.validate\.outputs\.channel == 'beta'/;
  const installer = stepBlocks.find((step) => step.startsWith('      - name: Build the installer'));
  const upload = stepBlocks.find((step) => step.startsWith('      - name: Upload installer artifacts'));
  assert.ok(installer && betaOnly.test(installer));
  assert.ok(upload && betaOnly.test(upload));
  assert.ok(stepBlocks.every((step) => betaOnly.test(step)));
  assert.match(buildJob, /name: macos[\s\S]*?CSC_IDENTITY_AUTO_DISCOVERY: 'false'/);
  assert.match(buildJob, /shell\/desktop\/dist\/\*\.dmg/);
});

test('packaging passes the auth backend to prepare-web', () => {
  assert.match(workflow, /AUTH_BACKEND: \$\{\{ steps\.target\.outputs\.auth_backend \}\}[\s\S]*prepare-web\.mjs [^\n]*"\$AUTH_HOSTS" "\$AUTH_BACKEND"/);
});

test('the desktop web build gets the Sentry address, so installed apps report errors', () => {
  const buildStep = workflow.split('- name: Build the web app')[1].split('- name: ')[0];
  assert.match(buildStep, /VITE_SENTRY_DSN: \$\{\{ secrets\.VITE_SENTRY_DSN \}\}/);
  assert.match(buildStep, /VITE_SENTRY_ENVIRONMENT: \$\{\{ steps\.target\.outputs\.build_target \}\}/);
  const caller = fs.readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const call = caller.split('uses: ./.github/workflows/desktop-release.yml')[1].split(/\n {2}\S/)[0];
  assert.match(call, /VITE_SENTRY_DSN: \$\{\{ secrets\.VITE_SENTRY_DSN \}\}/);
});

test('beta releases get a Store package that stays out of the update feed', () => {
  const step = workflow.split('- name: Build the Store package')[1].split('- name: ')[0];
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /GFC_APPX_VERSION: \$\{\{ inputs\.version \}\}/);
  assert.match(workflow, /gh release upload "\$RELEASE_TAG" artifacts\/\* --clobber\n[^\n]*\n +rm -f artifacts\/\*\.appx/);
  const caller = fs.readFileSync(new URL('../../.github/workflows/release-beta.yml', import.meta.url), 'utf8');
  for (const name of ['MSIX_IDENTITY_NAME', 'MSIX_PUBLISHER', 'MSIX_PUBLISHER_DISPLAY_NAME']) {
    assert.ok(caller.includes(`${name}: \${{ secrets.${name} }}`), name);
  }
});
