import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveStableWorkerTag } from './resolve-stable-worker-tag.mjs';

test('major prefixes resolve to the highest full stable tag for that major', () => {
  assert.equal(resolveStableWorkerTag('v1', ['v1.2.0', 'v1.10.0', 'v1.9.0', 'v10.0.0', 'v1.11.0-beta.1']), 'v1.10.0');
});

test('minor prefixes resolve to the highest patch tag for that minor', () => {
  assert.equal(resolveStableWorkerTag('v1.2', ['v1.2.1', 'v1.2.10', 'v1.20.0', 'v1.2.11-beta.1']), 'v1.2.10');
});

test('unsupported full tags are rejected by the prefix resolver', () => {
  assert.throws(() => resolveStableWorkerTag('v1.2.0', ['v1.2.0']), /Unsupported stable tag prefix/);
});
