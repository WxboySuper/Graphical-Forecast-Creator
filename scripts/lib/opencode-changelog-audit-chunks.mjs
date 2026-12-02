export const MAX_AUDIT_CHUNK_FILES = 80;
export const MAX_AUDIT_CHUNK_DIFF_CHARS = 90_000;

/** Partition every reviewable file diff into bounded batches without dropping content. */
export const chunkChangelogAuditDiffs = (
  fileDiffs,
  { maxFiles = MAX_AUDIT_CHUNK_FILES, maxDiffChars = MAX_AUDIT_CHUNK_DIFF_CHARS } = {},
) => {
  if (!Array.isArray(fileDiffs)) throw new Error('Changelog audit file diffs must be an array.');
  if (!Number.isSafeInteger(maxFiles) || maxFiles < 1 || !Number.isSafeInteger(maxDiffChars) || maxDiffChars < 1) {
    throw new Error('Changelog audit chunk limits must be positive integers.');
  }

  const chunks = [];
  let current = { files: [], diff: '', diffChars: 0 };
  for (const item of fileDiffs) {
    if (!item || typeof item.path !== 'string' || !item.path || typeof item.diff !== 'string') {
      throw new Error('Changelog audit file diff is invalid.');
    }
    if (item.diff.length > maxDiffChars) {
      throw new Error(`Changelog audit diff for ${item.path} exceeds the per-batch character limit.`);
    }
    if (current.files.length && (
      current.files.length >= maxFiles || current.diffChars + item.diff.length > maxDiffChars
    )) {
      chunks.push(current);
      current = { files: [], diff: '', diffChars: 0 };
    }
    current.files.push(item.path);
    current.diff += item.diff;
    current.diffChars += item.diff.length;
  }
  if (current.files.length || chunks.length === 0) chunks.push(current);
  return chunks;
};

/** Combine bounded audit results, failing closed when they cannot be represented safely. */
export const combineChangelogAuditChunkResults = (results) => {
  if (!Array.isArray(results) || results.length === 0) throw new Error('Changelog audit chunk results are required.');
  if (results.some((result) => result?.status === 'inconclusive')) return { status: 'inconclusive' };

  const updates = results.filter((result) => result?.status === 'update');
  if (!updates.length) {
    return results.every((result) => result?.status === 'current')
      ? { status: 'current' }
      : { status: 'inconclusive' };
  }

  const sections = new Set(updates.map((result) => result.section));
  const entries = [...new Set(updates.flatMap((result) => result.entries ?? []))];
  if (sections.size !== 1 || entries.length === 0 || entries.length > 4) return { status: 'inconclusive' };
  return { status: 'update', section: sections.values().next().value, entries };
};
