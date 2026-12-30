import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PRODUCTION_AUTH_BACKEND,
  PRODUCTION_AUTH_BACKENDS,
  productionAuthBackendBlocker,
  productionReleaseRefBlocker,
  productionWranglerConfigFor,
  resolveProductionAuthBackend,
} from './resolve-production-auth-backend.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepo = (relative) => readFileSync(path.join(repoRoot, relative), 'utf8').replaceAll('\r\n', '\n');
const script = path.join(repoRoot, 'scripts/resolve-production-auth-backend.mjs');

test('an unset or blank auth_backend resolves to firebase', () => {
  assert.equal(DEFAULT_PRODUCTION_AUTH_BACKEND, 'firebase');
  assert.equal(resolveProductionAuthBackend(undefined), 'firebase');
  assert.equal(resolveProductionAuthBackend(''), 'firebase');
  assert.equal(resolveProductionAuthBackend('   '), 'firebase');
});

test('a known backend name is trimmed and accepted, and unknown names are refused', () => {
  assert.deepEqual([...PRODUCTION_AUTH_BACKENDS], ['firebase', 'clerk-d1']);
  assert.equal(resolveProductionAuthBackend(' clerk-d1 '), 'clerk-d1');
  for (const bad of ['Firebase', 'clerk', 'd1', 'firebase,clerk-d1']) {
    assert.throws(() => resolveProductionAuthBackend(bad), /auth_backend must be one of firebase, clerk-d1/);
  }
});

test('firebase keeps the existing production Worker config, and clerk-d1 names the new one', () => {
  assert.equal(productionWranglerConfigFor('firebase'), 'cloudflare/wrangler.production.jsonc');
  assert.equal(productionWranglerConfigFor('clerk-d1'), 'cloudflare/wrangler.production.clerk-d1.jsonc');
  assert.ok(existsSync(path.join(repoRoot, productionWranglerConfigFor('clerk-d1'))));
  assert.throws(() => productionWranglerConfigFor('firebase-beta'), /No production Wrangler config/);
});

test('the Firebase target is never blocked, and clerk-d1 is blocked until its hostname is decided', () => {
  assert.equal(productionAuthBackendBlocker('firebase'), null);
  assert.equal(productionAuthBackendBlocker('firebase', 'SET_PRODUCTION_CLERK_D1_HOSTNAME'), null);
  assert.match(productionAuthBackendBlocker('clerk-d1'), /not enabled yet.*#1914/);
  assert.match(productionAuthBackendBlocker('clerk-d1', 'origin SET_PRODUCTION_CLERK_D1_HOSTNAME'), /not enabled yet.*#1914/);
});

test('clerk-d1 is refused from any ref outside stable/**, before the draft release exists', () => {
  // production-promote only allows stable/** branches and approved tags. The clerk-d1 draft is created before that gate,
  // so a run from main must stop here instead.
  assert.equal(productionReleaseRefBlocker('clerk-d1', 'refs/heads/stable/2.x'), null);
  for (const ref of ['refs/heads/main', 'refs/heads/feat/x', 'refs/tags/v2.1.0', 'refs/heads/stable', '', undefined]) {
    const blocker = productionReleaseRefBlocker('clerk-d1', ref);
    assert.match(blocker ?? '', /clerk-d1 releases must run from a stable\/\*\* branch/, `ref ${ref} must be refused`);
    assert.match(blocker, /production-promote/);
  }
});

test('the release ref rule never blocks firebase, so its release path is unchanged', () => {
  assert.equal(productionReleaseRefBlocker('firebase', 'refs/heads/main'), null);
  assert.equal(productionReleaseRefBlocker('firebase', undefined), null);
});

test('clerk-d1 is refused without the config it would deploy, so a missing file cannot open the gate', () => {
  assert.match(productionAuthBackendBlocker('clerk-d1', undefined), /not enabled yet/);
});

test('clerk-d1 opens only once the committed config names a real hostname', () => {
  const config = readRepo('cloudflare/wrangler.production.clerk-d1.jsonc');
  assert.equal(productionAuthBackendBlocker('clerk-d1', config.replace(/SET_PRODUCTION_CLERK_D1_HOSTNAME/g, 'clerk.example.test')), null);
});

test('the CLI writes the firebase outputs and leaves the production config unchanged', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gfc-auth-backend-'));
  try {
    const output = path.join(dir, 'github-output');
    execFileSync(process.execPath, [script], {
      env: { ...process.env, AUTH_BACKEND: '', GITHUB_OUTPUT: output },
      stdio: 'pipe',
    });
    assert.equal(readFileSync(output, 'utf8'), 'auth_backend=firebase\nwrangler_config=cloudflare/wrangler.production.jsonc\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the CLI reads GITHUB_REF and leaves firebase runs from main unaffected', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gfc-auth-backend-'));
  try {
    const output = path.join(dir, 'github-output');
    execFileSync(process.execPath, [script], {
      env: { ...process.env, AUTH_BACKEND: 'firebase', GITHUB_REF: 'refs/heads/main', GITHUB_OUTPUT: output },
      stdio: 'pipe',
    });
    assert.equal(readFileSync(output, 'utf8'), 'auth_backend=firebase\nwrangler_config=cloudflare/wrangler.production.jsonc\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the CLI fails a clerk-d1 run from main and writes no outputs', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gfc-auth-backend-'));
  try {
    const output = path.join(dir, 'github-output');
    assert.throws(() => execFileSync(process.execPath, [script], {
      env: { ...process.env, AUTH_BACKEND: 'clerk-d1', GITHUB_REF: 'refs/heads/main', GITHUB_OUTPUT: output },
      stdio: 'pipe',
    }), (error) => {
      assert.equal(error.status, 1);
      assert.match(String(error.stderr), /::error::clerk-d1 releases must run from a stable\/\*\* branch/);
      return true;
    });
    assert.equal(existsSync(output), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the CLI opens clerk-d1 from a stable line now that the hostname is set', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gfc-auth-backend-'));
  try {
    const output = path.join(dir, 'github-output');
    execFileSync(process.execPath, [script], {
      env: { ...process.env, AUTH_BACKEND: 'clerk-d1', GITHUB_REF: 'refs/heads/stable/3.x', GITHUB_OUTPUT: output },
      stdio: 'pipe',
    });
    assert.equal(readFileSync(output, 'utf8'), 'auth_backend=clerk-d1\nwrangler_config=cloudflare/wrangler.production.clerk-d1.jsonc\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Release | Stable exposes auth_backend as a choice that defaults to firebase', () => {
  const workflow = readRepo('.github/workflows/release-stable.yml');
  const input = workflow.split('\n      auth_backend:\n')[1]?.split('\npermissions:')[0] ?? '';
  assert.match(input, /required: true\n\s+default: firebase\n\s+type: choice\n\s+options:\n\s+- firebase\n\s+- clerk-d1/);
});

test('Release | Stable resolves auth_backend before any version, push or tag step', () => {
  const workflow = readRepo('.github/workflows/release-stable.yml');
  const resolveLine = workflow.split('\n  final_changelog_audit:\n')[0];
  assert.match(resolveLine, /auth_backend: \$\{\{ steps\.auth\.outputs\.auth_backend \}\}/);
  assert.match(resolveLine, /AUTH_BACKEND: \$\{\{ inputs\.auth_backend \}\}\n\s+GITHUB_REF: \$\{\{ github\.ref \}\}\n\s+run: node scripts\/resolve-production-auth-backend\.mjs/);
  assert.match(resolveLine, /sparse-checkout: \|\n\s+scripts\/resolve-production-auth-backend\.mjs\n\s+cloudflare\/wrangler\.production\.clerk-d1\.jsonc/);
  assert.doesNotMatch(workflow.split('\n  release:\n')[0], /git push|git tag|gh release create/);
});

test('Release | Stable hands the run ref to the resolver, so a clerk-d1 run from a disallowed ref stops before the draft', () => {
  const workflow = readRepo('.github/workflows/release-stable.yml');
  const resolveLine = workflow.split('\n  final_changelog_audit:\n')[0];
  assert.match(resolveLine, /AUTH_BACKEND: \$\{\{ inputs\.auth_backend \}\}\n\s+GITHUB_REF: \$\{\{ github\.ref \}\}\n\s+run: node scripts\/resolve-production-auth-backend\.mjs/);
});

test('the Firebase target does not reference the production Clerk+D1 config or the new backend switch', () => {
  const firebaseWorkflows = ['deploy-workers.yml', 'deploy-main-to-vps.yml', 'release-beta.yml', 'deploy-staging.yml']
    .filter((name) => existsSync(path.join(repoRoot, '.github/workflows', name)))
    .map((name) => [name, readRepo(path.join('.github/workflows', name))]);
  for (const [name, source] of firebaseWorkflows) {
    assert.doesNotMatch(source, /wrangler\.production\.clerk-d1/, `${name} must not deploy the Clerk+D1 production config`);
    assert.doesNotMatch(source, /resolve-production-auth-backend/, `${name} must not run the new release gate`);
  }
});

test('the flag registry has no auth, backend or storage switch, so the release input cannot change feature exposure', () => {
  const flags = JSON.parse(readRepo('server/flags.json'));
  const names = Object.keys(flags.flags ?? flags);
  for (const name of names) {
    assert.doesNotMatch(name, /auth|clerk|d1|backend|storage|firestore/i, `flag ${name} must not select an auth or storage backend`);
  }
});
