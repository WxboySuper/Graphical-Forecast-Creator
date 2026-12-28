'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { storeVersion, setManifestVersion } = require('../scripts/appx-version.cjs');

test('each beta and release gets a higher Store version than the last', () => {
  const ordered = ['3.0.0-beta.1', '3.0.0-beta.87', '3.0.0', '3.0.1-beta.1', '3.0.1'];
  assert.deepEqual(ordered.map(storeVersion), ['3.0.1.0', '3.0.87.0', '3.0.999.0', '3.0.1001.0', '3.0.1999.0']);
});

test('refuses versions it cannot order', () => {
  assert.throws(() => storeVersion('3.0.0-rc.1'));
  assert.throws(() => storeVersion('3.0.0-beta.999'));
  // Each part of a Store version stops at 65535.
  assert.throws(() => storeVersion('3.0.65'));
  assert.throws(() => storeVersion('65536.0.0'));
  assert.equal(storeVersion('3.0.65-beta.535'), '3.0.65535.0');
});

test('rewrites only the Identity version', () => {
  const manifest = '<?xml version="1.0"?><Identity Name="a"\n Version="3.0.0.0" /><T MinVersion="10.0.1.0"/>';
  assert.equal(
    setManifestVersion(manifest, '3.0.87.0'),
    '<?xml version="1.0"?><Identity Name="a"\n Version="3.0.87.0" /><T MinVersion="10.0.1.0"/>',
  );
});
