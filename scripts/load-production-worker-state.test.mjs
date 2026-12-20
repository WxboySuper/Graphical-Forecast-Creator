import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectLatestWorkerStateArtifact } from './load-production-worker-state.mjs';

test('selects the newest unexpired state artifact from a completed production workflow run', () => {
  const artifacts = [
    { expired: false, created_at: '2026-01-01T00:00:00Z', workflow_run: { id: 2 } },
    { expired: false, created_at: '2026-01-02T00:00:00Z', workflow_run: { id: 1 } },
    { expired: true, created_at: '2026-01-01T12:00:00Z', workflow_run: { id: 1 } },
    { expired: false, created_at: '2026-01-04T00:00:00Z', workflow_run: { id: 3 } },
  ];

  assert.equal(selectLatestWorkerStateArtifact(artifacts, [1, 2])?.workflow_run.id, 1);
});

test('returns no state artifact when no completed production run has one', () => {
  assert.equal(selectLatestWorkerStateArtifact([], []), undefined);
});

test('fails closed when the newest completed production state artifact has expired', () => {
  assert.throws(() => selectLatestWorkerStateArtifact([
    { expired: false, created_at: '2026-01-01T00:00:00Z', workflow_run: { id: 1 } },
    { expired: true, created_at: '2026-01-02T00:00:00Z', workflow_run: { id: 2 } },
  ], [1, 2]), /Latest Worker deployment state artifact expired/);
});
