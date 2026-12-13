export const MAX_AUDIT_CHUNK_FILES = 80;
export const MAX_AUDIT_CHUNK_DIFF_CHARS = 90_000;
export const MAX_AUDIT_CHUNKS = 4;

/** Lockfiles are generated and huge; package.json still shows the dependency changes. */
export const isGeneratedLockfile = (file) => /(^|\/)pnpm-lock\.yaml$/.test(file);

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
  return chunk.files.length >= maxFiles || chunk.diffChars + item.diff.length > maxDiffChars;
}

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

/** Create the public inconclusive result used when audit batches cannot be reconciled. */
function inconclusiveResult() {
  return { status: 'inconclusive' };
}

/** Create the public current result when every audit batch is current. */
function currentResult() {
  return { status: 'current' };
}

/** Combine compatible update batches while preserving fail-closed limits. */
function combineUpdates(updates) {
  if (updates.length === 0) return currentResult();
  const sections = new Set(updates.map(({ section }) => section));
  const entries = [...new Set(updates.flatMap(({ entries: lines }) => lines ?? []))];
  if (sections.size !== 1) return inconclusiveResult();
  if (entries.length === 0) return inconclusiveResult();
  if (entries.length > 4) return inconclusiveResult();
  return { status: 'update', section: sections.values().next().value, entries };
}

/** Partition every reviewable file diff into bounded batches without dropping content. */
export const chunkChangelogAuditDiffs = (fileDiffs, {
  maxFiles = MAX_AUDIT_CHUNK_FILES,
  maxDiffChars = MAX_AUDIT_CHUNK_DIFF_CHARS,
  maxChunks = MAX_AUDIT_CHUNKS,
} = {}) => {
  validateChunkInputs(fileDiffs, maxFiles, maxDiffChars, maxChunks);
  if (fileDiffs.length > maxFiles * maxChunks) return { status: 'inconclusive', reason: 'too-many-files' };
  const chunks = [newChunk()];
  for (const item of fileDiffs) {
    if (!validFileDiff(item)) throw new Error('Changelog audit file diff is invalid.');
    if (item.diff.length > maxDiffChars) return { status: 'inconclusive', reason: 'oversized-file-diff' };
    if (shouldStartChunk(chunks.at(-1), item, maxFiles, maxDiffChars)) chunks.push(newChunk());
    appendFile(chunks.at(-1), item);
  }
  return chunks.length > maxChunks ? { status: 'inconclusive', reason: 'too-many-chunks' } : chunks;
};

/** Identify successful model subprocess outcomes; timeouts and exits remain incomplete. */
export function isAuditBatchComplete(run) {
  return !run.error && run.status === 0;
}

/** Combine bounded audit results, failing closed when they cannot be represented safely. */
export const combineChangelogAuditChunkResults = (results) => {
  if (!Array.isArray(results) || results.length === 0) throw new Error('Changelog audit chunk results are required.');
  if (results.some((result) => result?.status !== 'current' && result?.status !== 'update')) return inconclusiveResult();
  return combineUpdates(results.filter((result) => result.status === 'update'));
};
