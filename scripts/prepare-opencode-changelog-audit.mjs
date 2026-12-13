import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chunkChangelogAuditDiffs, isNotUserFacing } from './lib/opencode-changelog-audit-chunks.mjs';
import { createChangelogAuditPrompt } from './lib/opencode-changelog-audit-prompt.mjs';

const contextPath = process.env.CONTEXT_PATH;
const promptPath = process.env.PROMPT_PATH;
const outputPath = process.env.OUTPUT_PATH;
if (!contextPath || !promptPath || !outputPath) throw new Error('Changelog audit context, prompt, and output paths are required.');

const context = JSON.parse(readFileSync(contextPath, 'utf8'));
/** Read Git output verbatim so adjacent file diff headers stay separated. */
const gitRaw = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
/** Git output without surrounding whitespace. */
const git = (args) => gitRaw(args).trim();
const head = git(['rev-parse', 'HEAD']);
if (head !== context.headSha) throw new Error('Checked-out changelog audit revision does not match the prepared target ref.');

const baseline = context.baselineSha ?? git(['rev-list', '--first-parent', '--max-count=51', head]).split(/\r?\n/).filter(Boolean).at(-1);
const base = baseline ?? '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const sensitive = (file) => /(^|\/)\.env(?:\.|$)/i.test(file) || /\.(?:pem|key|p12|pfx)$/i.test(file);

/** Write the prompt manifest or result and tell the workflow whether the model needs to run. */
function finish(path, body, run, message) {
  writeFileSync(path, JSON.stringify(body), 'utf8');
  process.stdout.write(`${message}\n`);
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `run=${run}\n`, { flag: 'a' });
  process.exit(0);
}

/** Recent first-parent commits (one per merged pull request) that touched these files, for context. */
const commitsFor = (files) => git(['log', '--first-parent', '--max-count=100', '--format=%h %s %b%x00', `${base}..${head}`, '--', ...files])
  .split('\0').map((commit) => commit.replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean);

// The net diff from the baseline, so work that was later undone is never reported.
const changedFiles = git(['diff', '--name-only', '--no-renames', base, head]).split(/\r?\n/).filter(Boolean);
const reviewable = changedFiles.filter((file) => file !== 'CHANGELOG.md' && !sensitive(file) && !isNotUserFacing(file));
if (!reviewable.length) finish(outputPath, { status: 'current' }, false, 'No user-facing files changed since the changelog audit baseline.');

const fileDiffs = reviewable.map((file) => ({
  path: file,
  diff: gitRaw(['diff', '--no-ext-diff', '--unified=2', base, head, '--', file]),
}));
// Size is the only split: it is what the model call is actually limited by.
const chunks = chunkChangelogAuditDiffs(fileDiffs);
if (!Array.isArray(chunks)) {
  finish(promptPath, { version: 1, status: 'inconclusive', chunks: [] }, true,
    `Changelog audit cannot safely cover this range (${chunks.reason}); marked inconclusive.`);
}

const changelog = readFileSync('CHANGELOG.md', 'utf8');
const prompts = chunks.map((chunk, index) => createChangelogAuditPrompt({
  context,
  index: index + 1,
  totalChunks: chunks.length,
  skippedFiles: changedFiles.length - reviewable.length,
  omittedSensitivePaths: JSON.stringify(changedFiles.filter(sensitive)),
  commitsJson: JSON.stringify({ baseline: base, head, commits: commitsFor(chunk.files) }),
  chunk,
  changelog,
}));
finish(promptPath, { version: 1, chunks: prompts }, true,
  `Prepared ${prompts.length} bounded changelog audit batch(es) covering ${reviewable.length} of ${changedFiles.length} changed file(s).`);
