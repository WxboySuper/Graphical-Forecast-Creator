import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkChangelogAuditDiffs,
  combineChangelogAuditChunkResults,
  isAuditBatchComplete,
  isGeneratedLockfile,
} from './opencode-changelog-audit-chunks.mjs';

const entry = '- **Forecast export:** Preserve the selected outlook when exporting the current forecast.';

test('chunks every file diff under both existing audit limits', () => {
  const diffs = Array.from({ length: 112 }, (_, index) => ({
    path: `src/file-${index}.ts`,
    diff: `diff-${index}\n${'x'.repeat(index % 7 + 1)}`,
  }));
  const chunks = chunkChangelogAuditDiffs(diffs, { maxFiles: 40, maxDiffChars: 300, maxChunks: 10 });
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.files.length <= 40);
    assert.ok(chunk.diffChars <= 300);
    assert.equal(chunk.diff.length, chunk.diffChars);
  }
  assert.deepEqual(chunks.flatMap(({ files }) => files), diffs.map(({ path }) => path));
  assert.equal(chunks.map(({ diff }) => diff).join(''), diffs.map(({ diff }) => diff).join(''));
  assert.equal(chunks.reduce((total, chunk) => total + chunk.diffChars, 0), diffs.reduce((total, item) => total + item.diff.length, 0));
});

test('preserves the newline between adjacent git file diffs within the counted batch', () => {
  const first = 'diff --git a/one.txt b/one.txt\n@@ -1 +1 @@\n-old\n+new\n';
  const second = 'diff --git a/two.txt b/two.txt\n@@ -1 +1 @@\n-before\n+after\n';
  const [chunk] = chunkChangelogAuditDiffs([
    { path: 'one.txt', diff: first },
    { path: 'two.txt', diff: second },
  ]);
  assert.equal(chunk.diff, first + second);
  assert.equal(chunk.diffChars, first.length + second.length);
  assert.match(chunk.diff, /\+new\ndiff --git a\/two\.txt/);
});

test('keeps an empty range auditable and fails closed for oversized or excessive ranges', () => {
  assert.deepEqual(chunkChangelogAuditDiffs([]), [{ files: [], diff: '', diffChars: 0 }]);
  assert.deepEqual(
    chunkChangelogAuditDiffs([{ path: 'large.txt', diff: '12345' }], { maxDiffChars: 4 }),
    { status: 'inconclusive', reason: 'oversized-file-diff' },
  );
  assert.deepEqual(
    chunkChangelogAuditDiffs([
      { path: 'a', diff: '1' }, { path: 'b', diff: '2' }, { path: 'c', diff: '3' }, { path: 'd', diff: '4' },
    ], { maxDiffChars: 1, maxChunks: 2 }),
    { status: 'inconclusive', reason: 'too-many-chunks' },
  );
  assert.deepEqual(
    chunkChangelogAuditDiffs(Array.from({ length: 3 }, (_, index) => ({ path: `file-${index}`, diff: 'x' })), { maxFiles: 1, maxChunks: 2 }),
    { status: 'inconclusive', reason: 'too-many-files' },
  );
});

test('combines current and same-section updates without duplicate entries', () => {
  assert.deepEqual(combineChangelogAuditChunkResults([{ status: 'current' }, { status: 'current' }]), { status: 'current' });
  assert.deepEqual(combineChangelogAuditChunkResults([
    { status: 'current' },
    { status: 'update', section: 'Fixed', entries: [entry] },
    { status: 'update', section: 'Fixed', entries: [entry] },
  ]), { status: 'update', section: 'Fixed', entries: [entry] });
});

test('fails closed for inconclusive chunks, mixed sections, or too many entries', () => {
  assert.deepEqual(combineChangelogAuditChunkResults([{ status: 'current' }, { status: 'inconclusive' }]), { status: 'inconclusive' });
  assert.deepEqual(combineChangelogAuditChunkResults([
    { status: 'update', section: 'Fixed', entries: [entry] },
    { status: 'update', section: 'Security', entries: [entry.replace('Forecast export', 'Security update')] },
  ]), { status: 'inconclusive' });
  assert.deepEqual(combineChangelogAuditChunkResults([
    { status: 'update', section: 'Fixed', entries: [entry, ...Array.from({ length: 4 }, (_, index) => entry.replace('Forecast export', `Change ${index}`))] },
  ]), { status: 'inconclusive' });
});

test('treats failed and timed-out audit subprocesses as incomplete', () => {
  assert.equal(isAuditBatchComplete({ status: 0 }), true);
  assert.equal(isAuditBatchComplete({ status: 1, stderr: 'model failed' }), false);
  assert.equal(isAuditBatchComplete({ status: null, error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }) }), false);
});

test('leaves pnpm lockfile diffs out of the model batches', () => {
  assert.ok(isGeneratedLockfile('pnpm-lock.yaml'));
  assert.ok(isGeneratedLockfile('server/pnpm-lock.yaml'));
  assert.ok(!isGeneratedLockfile('package.json'));
  assert.ok(!isGeneratedLockfile('docs/pnpm-lock.yaml.md'));
});
