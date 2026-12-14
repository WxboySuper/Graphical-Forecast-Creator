import assert from 'node:assert/strict';
import test from 'node:test';
import {
  packageVersionForStableTag,
  selectPreviousStableTag,
  stableReleaseTagForVersion,
  stableTagsForLine,
  stableTagMatchesVersion,
} from './stable-release-tag.mjs';

test('shortens only flat stable tags and keeps padded package versions', () => {
  assert.equal(stableReleaseTagForVersion('2.0.0'), 'v2');
  assert.equal(stableReleaseTagForVersion('2.4.0'), 'v2.4');
  assert.equal(stableReleaseTagForVersion('2.4.1'), 'v2.4.1');
  assert.equal(stableReleaseTagForVersion('3.0.0-beta.3'), 'v3.0.0-beta.3');
});

test('matches historical padded and future short tags to the same padded SemVer', () => {
  assert.equal(packageVersionForStableTag('v2.3.0'), '2.3.0');
  assert.equal(packageVersionForStableTag('v2.4'), '2.4.0');
  assert.equal(packageVersionForStableTag('v2'), '2.0.0');
  assert.equal(packageVersionForStableTag('v2.0'), null);
  assert.equal(stableTagMatchesVersion('v2.3.0', '2.3.0'), true);
  assert.equal(stableTagMatchesVersion('v2.4', '2.4.0'), true);
  assert.equal(stableTagMatchesVersion('v2.4', '2.4.1'), false);
  assert.equal(stableTagMatchesVersion('v3.0.0-beta.3', '3.0.0-beta.3'), true);
});

test('selects the previous stable tag numerically across short and padded history', () => {
  assert.equal(selectPreviousStableTag({
    version: '2.10.0',
    tags: ['v2.9.0', 'v2.4', 'v2.3.0', 'v2.10', 'v3.0.0-beta.1', 'v1.9.0'],
  }), 'v2.9.0');
  assert.equal(selectPreviousStableTag({
    version: '2.5.0',
    tags: ['v2.4', 'v2.4.0', 'v2.4.1', 'v2.3.0'],
    majorOnly: true,
  }), 'v2.4.1');
  assert.equal(selectPreviousStableTag({ version: '3.0.0', tags: ['v2.4', 'v2.3.0'] }), 'v2.4');
});

test('selects short and historical padded tags for the matching audit line', () => {
  const tags = ['v3.0', 'v2.4.1', 'v2.4.0', 'v2.4', 'v2.3.0', 'v2.0.0', 'v2.4.0-beta.1'];
  assert.deepEqual(stableTagsForLine({ line: '2', tags }), ['v2.4.1', 'v2.4.0', 'v2.4', 'v2.3.0', 'v2.0.0']);
  assert.deepEqual(stableTagsForLine({ line: '2.4', tags }), ['v2.4.1', 'v2.4.0', 'v2.4']);
  assert.deepEqual(stableTagsForLine({ line: '2.x', tags }), []);
});
