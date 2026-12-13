import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkChangelogAuditDiffs,
  combineChangelogAuditChunkResults,
  isNotUserFacing,
  needsCondensing,
  createCondensePrompt,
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

test('leaves only files that cannot reach users out of the model batches', () => {
  for (const file of ['pnpm-lock.yaml', 'server/pnpm-lock.yaml', 'src/a.test.tsx', 'e2e/map.spec.ts', 'docs/agents/x.md', '.github/workflows/ci.yml', 'AGENTS.md']) {
    assert.ok(isNotUserFacing(file), file);
  }
  for (const file of ['package.json', 'privacy_policy.md', 'tos.md', 'scripts/marketing/build.mjs', 'src/testing/panel.tsx']) {
    assert.ok(!isNotUserFacing(file), file);
  }
});

test('asks to condense only when every batch answered and the updates do not fit together', () => {
  /** A batch result proposing `count` distinct bullets. */
  const update = (section, count) => ({ status: 'update', section, entries: Array.from({ length: count }, (_, n) => `${entry} ${section} ${n}`) });
  assert.ok(needsCondensing([update('Fixed', 3), update('Fixed', 5)]));
  assert.ok(needsCondensing([update('Added', 1), update('Fixed', 1)]));
  assert.ok(!needsCondensing([update('Fixed', 2), { status: 'current' }]));
  assert.ok(!needsCondensing([update('Fixed', 3), { status: 'inconclusive' }]));
  assert.ok(createCondensePrompt([update('Added', 1), { status: 'current' }]).includes('"section":"Added"'));
});
