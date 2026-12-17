import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAllowedWorkflowRef } from './validate-production-workflow-ref.mjs';

test('accepts stable branches and release tags for production', () => {
  for (const ref of [
    'refs/heads/stable/2.x',
    'refs/heads/stable/2.1.x',
    'refs/tags/v2',
    'refs/tags/v2.1',
    'refs/tags/v2.1.0',
    'refs/tags/v1.7.7',
  ]) {
    assert.equal(isAllowedWorkflowRef('production', ref), true, ref);
  }
});

test('accepts beta deployments from main without production approval', () => {
  assert.equal(isAllowedWorkflowRef('beta', 'refs/heads/main'), true);
});

test('rejects non-stable workflow refs and non-main beta workflow refs', () => {
  for (const ref of [
    'refs/heads/main',
    'refs/heads/feature/deploy-test',
    'refs/heads/stable/preview',
    'refs/tags/v3.0.0-beta.32',
    'refs/tags/v2.1.1-beta.1',
    'v2.1.0',
  ]) {
    assert.equal(isAllowedWorkflowRef('production', ref), false, ref);
  }
  assert.equal(isAllowedWorkflowRef('beta', 'refs/heads/feature/deploy-test'), false);
  assert.equal(isAllowedWorkflowRef('unexpected', 'refs/heads/main'), false);
});
