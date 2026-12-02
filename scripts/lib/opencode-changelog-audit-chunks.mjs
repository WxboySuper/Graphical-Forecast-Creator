export const MAX_AUDIT_CHUNK_FILES = 80;
export const MAX_AUDIT_CHUNK_DIFF_CHARS = 90_000;
export const MAX_AUDIT_CHUNKS = 4;

/** Create an empty bounded diff batch. */
function newChunk() {
  return { files: [], diff: '', diffChars: 0 };
}

/** Append one file diff to its assigned batch. */
function appendFile(chunk, item) {
  chunk.files.push(item.path);
  chunk.diff += item.diff;
  chunk.diffChars += item.diff.length;
}

/** Report whether adding a diff would exceed either batch bound. */
function shouldStartChunk(chunk, item, maxFiles, maxDiffChars) {
  if (chunk.files.length === 0) return false;
  return chunk.files.length >= maxFiles || chunk.diffChars + item.diff.length > maxDiffChars;
}

/** Partition every reviewable file diff into bounded batches without dropping content. */
export const chunkChangelogAuditDiffs = (fileDiffs, {
  maxFiles = MAX_AUDIT_CHUNK_FILES,
  maxDiffChars = MAX_AUDIT_CHUNK_DIFF_CHARS,
  maxChunks = MAX_AUDIT_CHUNKS,
} = {}) => {
  validateChunkInputs(fileDiffs, maxFiles, maxDiffChars, maxChunks);
  if (fileDiffs.length > maxFiles * maxChunks) return { status: 'inconclusive', reason: 'too-many-files' };
  const chunks = [];
  let current = newChunk();
  for (const item of fileDiffs) {
    if (!validFileDiff(item)) throw new Error('Changelog audit file diff is invalid.');
    if (item.diff.length > maxDiffChars) return { status: 'inconclusive', reason: 'oversized-file-diff' };
    if (shouldStartChunk(current, item, maxFiles, maxDiffChars)) {
      chunks.push(current);
      current = newChunk();
    }
    appendFile(current, item);
  }
  if (current.files.length || chunks.length === 0) chunks.push(current);
  return chunks.length > maxChunks ? { status: 'inconclusive', reason: 'too-many-chunks' } : chunks;
};

/** Validate the diff manifest and positive batch limits. */
function validateChunkInputs(fileDiffs, maxFiles, maxDiffChars, maxChunks) {
  if (!Array.isArray(fileDiffs)) throw new Error('Changelog audit file diffs must be an array.');
  if (![maxFiles, maxDiffChars, maxChunks].every((limit) => Number.isSafeInteger(limit) && limit > 0)) {
    throw new Error('Changelog audit chunk limits must be positive integers.');
  }
}

/** Check that a diff has a usable path and textual body. */
function validFileDiff(item) {
  return Boolean(item && typeof item.path === 'string' && item.path && typeof item.diff === 'string');
}

/** Combine bounded audit results, failing closed when they cannot be represented safely. */
export const combineChangelogAuditChunkResults = (results) => {
  if (!Array.isArray(results) || results.length === 0) throw new Error('Changelog audit chunk results are required.');
  if (results.some((result) => result?.status !== 'current' && result?.status !== 'update')) return { status: 'inconclusive' };
  return combineUpdates(results.filter((result) => result.status === 'update'));
};

/** Combine compatible update batches while preserving fail-closed limits. */
function combineUpdates(updates) {
  if (updates.length === 0) return { status: 'current' };
  const sections = new Set(updates.map(({ section }) => section));
  const entries = [...new Set(updates.flatMap(({ entries: lines }) => lines ?? []))];
  if (sections.size !== 1 || entries.length === 0 || entries.length > 4) return { status: 'inconclusive' };
  return { status: 'update', section: sections.values().next().value, entries };
}
