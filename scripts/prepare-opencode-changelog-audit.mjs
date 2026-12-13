import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chunkChangelogAuditDiffs } from './lib/opencode-changelog-audit-chunks.mjs';
import { createChangelogAuditPrompt } from './lib/opencode-changelog-audit-prompt.mjs';
import { AUDIT_WINDOW_COMMITS, assignFilesToWindows, MAX_AUDIT_WINDOWS, splitAuditWindows } from './lib/opencode-changelog-audit-windows.mjs';

const contextPath = process.env.CONTEXT_PATH;
const promptPath = process.env.PROMPT_PATH;
const outputPath = process.env.OUTPUT_PATH;
if (!contextPath || !promptPath || !outputPath) throw new Error('Changelog audit context, prompt, and output paths are required.');

const context = JSON.parse(readFileSync(contextPath, 'utf8'));
const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 }).trim();
const head = git(['rev-parse', 'HEAD']);
/** Read file patches verbatim so adjacent Git diff headers stay separated. */
const gitDiff = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
if (head !== context.headSha) throw new Error('Checked-out changelog audit revision does not match the prepared target ref.');
// First-parent history counts one entry per merged pull request, not every commit inside it.
const range = context.baselineSha ? [`${context.baselineSha}..${head}`] : ['--max-count=51', head];
// One past the limit is enough to know the range is too long, without reading all of it.
const readLimit = `--max-count=${AUDIT_WINDOW_COMMITS * MAX_AUDIT_WINDOWS + 1}`;
const commits = git(['log', '--first-parent', '--format=%H%x09%s', readLimit, ...range]).split(/\r?\n/).filter(Boolean);
if (!commits.length) {
  writeFileSync(outputPath, JSON.stringify({ status: 'current' }), 'utf8');
  process.stdout.write('No new commits since the changelog audit baseline.\n');
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, 'run=false\n', { flag: 'a' });
  process.exit(0);
}

const baseline = context.baselineSha ?? git(['rev-list', '--first-parent', '--max-count=51', head]).split(/\r?\n/).filter(Boolean).at(-1);
const base = baseline ?? '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const sensitive = (file) => /(^|\/)\.env(?:\.|$)/i.test(file) || /\.(?:pem|key|p12|pfx)$/i.test(file);

/** Record that the range cannot be audited safely and stop without calling the model. */
function inconclusive(reason) {
  writeFileSync(promptPath, JSON.stringify({ version: 1, status: 'inconclusive', chunks: [] }), 'utf8');
  process.stdout.write(`Changelog audit cannot safely cover this range (${reason}); marked inconclusive.\n`);
  writeFileSync(process.env.GITHUB_OUTPUT, 'run=true\n', { flag: 'a' });
  process.exit(0);
}

const windows = splitAuditWindows(commits, base);
if (!windows) inconclusive('too-many-commits');

/** Paths that differ between two commits. Renames stay as a removal plus an addition so none is lost. */
const changedBetween = (from, to) => git(['diff', '--name-only', '--no-renames', from, to]).split(/\r?\n/).filter(Boolean);
const assigned = assignFilesToWindows(changedBetween(base, head), windows.map((window) => changedBetween(window.base, window.head)));

// Diffs are always baseline to head, so a group never reports something a later group undid.
const batches = windows.flatMap((window, index) => {
  const changedFiles = assigned[index];
  if (!changedFiles.length && windows.length > 1) return [];
  const fileDiffs = changedFiles.filter((file) => file !== 'CHANGELOG.md' && !sensitive(file)).map((file) => ({
    path: file,
    diff: gitDiff(['diff', '--no-ext-diff', '--unified=2', base, head, '--', file]),
  }));
  const chunks = chunkChangelogAuditDiffs(fileDiffs);
  if (!Array.isArray(chunks)) inconclusive(chunks.reason);
  return chunks.map((chunk) => ({ window, changedFiles, chunk }));
});
if (!batches.length) {
  writeFileSync(outputPath, JSON.stringify({ status: 'current' }), 'utf8');
  process.stdout.write('The range has no net file changes since the baseline.\n');
  writeFileSync(process.env.GITHUB_OUTPUT, 'run=false\n', { flag: 'a' });
  process.exit(0);
}

const changelog = readFileSync('CHANGELOG.md', 'utf8');
const prompts = batches.map(({ window, changedFiles, chunk }, index) => createChangelogAuditPrompt({
  context,
  index: index + 1,
  totalChunks: batches.length,
  changedFiles: JSON.stringify(changedFiles),
  omittedSensitivePaths: JSON.stringify(changedFiles.filter(sensitive)),
  commitsJson: JSON.stringify({ baseline: window.base, head: window.head, commits: window.commits.map((line) => line.slice(0, 700)) }),
  chunk,
  changelog,
}));
writeFileSync(promptPath, JSON.stringify({ version: 1, chunks: prompts }), 'utf8');
process.stdout.write(`Prepared ${prompts.length} bounded changelog audit batch(es) covering ${commits.length} commit(s) in ${windows.length} group(s).\n`);
writeFileSync(process.env.GITHUB_OUTPUT, 'run=true\n', { flag: 'a' });
