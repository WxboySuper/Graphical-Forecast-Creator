'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { feedUrlForChannel, normalizeChannel, readChannel, resolveAppFile, writeChannel } = require('../src/shared.cjs');

const tempDirs = [];
test.after(() => tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gfc-desktop-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'assets'));
  fs.writeFileSync(path.join(root, 'index.html'), '<html></html>');
  fs.writeFileSync(path.join(root, 'assets', 'app.js'), '1');
  return root;
};

test('each channel has its own rolling release feed', () => {
  assert.match(feedUrlForChannel('stable'), /desktop-channel-stable$/);
  assert.match(feedUrlForChannel('beta'), /desktop-channel-beta$/);
  assert.equal(normalizeChannel('nightly'), 'stable');
});

test('serves real files and falls back to index.html for app routes', () => {
  const root = makeRoot();
  assert.equal(resolveAppFile(root, '/assets/app.js'), path.join(root, 'assets', 'app.js'));
  assert.equal(resolveAppFile(root, '/'), path.join(root, 'index.html'));
  assert.equal(resolveAppFile(root, '/forecast'), path.join(root, 'index.html'));
});

test('missing assets return null instead of index.html', () => {
  assert.equal(resolveAppFile(makeRoot(), '/assets/missing.js'), null);
});

test('rejects paths that leave the app folder', () => {
  const root = makeRoot();
  assert.equal(resolveAppFile(root, '/../secret.txt'), null);
  assert.equal(resolveAppFile(root, '/%2e%2e/%2e%2e/secret.txt'), null);
  assert.equal(resolveAppFile(root, '/%E0%A4%A'), null);
});

test('remembers the chosen channel and falls back to the build default', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gfc-settings-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'settings.json');
  assert.equal(readChannel(file, 'beta'), 'beta');
  writeChannel(file, 'stable');
  assert.equal(readChannel(file, 'beta'), 'stable');
});
