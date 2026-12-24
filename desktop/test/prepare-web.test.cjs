'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/** Runs a copy of the script in a temporary folder, so the real desktop/web is never replaced. */
const prepare = (extraArgs, env = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-web-'));
  try {
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.mkdirSync(path.join(root, 'build'));
    fs.writeFileSync(path.join(root, 'build', 'index.html'), '<html></html>');
    const script = path.join(root, 'scripts', 'prepare-web.mjs');
    fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'prepare-web.mjs'), script);
    const args = [script, path.join(root, 'build'), 'stable', 'stable/3.x', '3.0.0', 'https://app.gfcweather.com', '', ...extraArgs];
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, ...env } });
    const infoFile = path.join(root, 'build-info.json');
    return { status: result.status, info: fs.existsSync(infoFile) ? JSON.parse(fs.readFileSync(infoFile, 'utf8')) : null };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
};

test('prepare-web records a Clerk build from the auth backend argument', () => {
  assert.equal(prepare(['clerk-d1']).info.clerk, true);
  assert.equal(prepare(['firebase']).info.clerk, false);
});

test('prepare-web ignores a Clerk key left in the environment', () => {
  assert.equal(prepare([], { CLERK_PUBLISHABLE_KEY: 'pk_test_stray' }).info.clerk, false);
});

test('prepare-web rejects an unknown auth backend', () => {
  assert.notEqual(prepare(['clerk']).status, 0);
});
