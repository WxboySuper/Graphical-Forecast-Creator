import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const requireFromHere = createRequire(import.meta.url);
const { parse } = requireFromHere('yaml');

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = readFileSync(path.join(repositoryRoot, '.github/workflows/ocr-review.yml'), 'utf8');
const workflow = parse(source);
const job = workflow.jobs['ocr-review'];
const steps = job.steps;
const stepById = (id) => steps.find((step) => step.id === id);

test('OCR review runs on every pull request head SHA', () => {
  assert.deepEqual(workflow.on.pull_request_target.types, ['opened', 'ready_for_review', 'synchronize', 'reopened', 'edited']);
  assert.deepEqual(workflow.on.issue_comment.types, ['created']);
  assert.equal(workflow.concurrency['cancel-in-progress'], false, 'a newer head must not cancel the run that still owes a result');
  assert.match(workflow.concurrency.group, /gfc-ocr-/);
});

test('the automatic and the manual review do not share a concurrency group', () => {
  // GitHub drops a queued run when a newer run enters the same group. A
  // manual /ocr review queued behind an automatic run would vanish the next
  // time somebody pushed, so the two paths get separate per-PR groups.
  const group = workflow.concurrency.group;
  assert.match(group, /gfc-ocr-pr-/);
  assert.match(group, /gfc-ocr-manual-/);
});

test('the job itself never filters a pull request event', () => {
  // A job-level `if` that skips a PR event leaves the required check pending
  // on that head SHA, which is exactly what blocks the merge. Draft, HOLD/WIP,
  // and fork PRs are handled by a step-level skip instead.
  const pullRequestBranch = job.if.split('||')[0];
  assert.match(pullRequestBranch, /github\.event_name == 'pull_request_target'/);
  assert.doesNotMatch(pullRequestBranch, /&&/, 'the pull request branch of the job `if` must stay unconditional');
  assert.doesNotMatch(job.if, /draft/);
  assert.doesNotMatch(job.if, /HOLD/);
  assert.doesNotMatch(job.if, /WIP/);
  assert.doesNotMatch(source, /actions\/checkout/, 'pull_request_target must never check out pull request head code');
});

test('the pull request title never reaches a shell', () => {
  // pull_request_target runs with a write-scoped token and the API key
  // secret, so a title that lands in a run: block is a shell injection. The
  // title may only be read through env: or an expression.
  for (const step of steps.filter((candidate) => typeof candidate.run === 'string')) {
    assert.doesNotMatch(
      step.run,
      /github\.event\.pull_request\.title/,
      `the title must not be interpolated into "${step.name}"`,
    );
  }
});

test('the workflow keeps its token permissions', () => {
  // The gate reads review threads and compares commits with the job token it
  // already has. Nothing here may widen what that token can do.
  assert.deepEqual(workflow.permissions, {
    contents: 'read',
    'pull-requests': 'write',
    statuses: 'write',
  });
});

test('a draft, HOLD/WIP, or fork pull request skips the review and still passes the gate', () => {
  const skip = stepById('skip');
  assert.ok(skip, 'the job needs a step-level skip decision');
  assert.match(skip.env.PR_DRAFT, /github\.event\.pull_request\.draft/);
  assert.match(skip.run, /skip=\$skip/);

  const ocr = stepById('ocr');
  assert.equal(ocr.if, "steps.skip.outputs.skip != 'true'");

  const digest = stepById('ocr-digest');
  assert.match(digest.if, /always\(\)/);
  assert.match(digest.if, /steps\.skip\.outputs\.skip != 'true'/);
  assert.match(digest.if, /steps\.ocr\.outcome != 'cancelled'/);
  assert.match(digest.if, /steps\.ocr\.outcome != 'skipped'/);

  const gate = stepById('ocr-gate');
  assert.equal(gate.if, 'always()');
  assert.match(gate.with.script, /OCR_SKIPPED === 'true'/);
  assert.match(gate.with.script, /core\.info\('OCR gate passed: this revision was skipped/);
  // A review that ran and failed still fails the gate.
  assert.match(gate.with.script, /outcome !== 'success'/);
  assert.match(gate.with.script, /core\.setFailed\(`OCR review did not complete/);
});

test('the model is not called again once a review has succeeded', () => {
  const skip = stepById('skip');
  assert.match(skip.run, /ocr-reviewed/);
  assert.match(skip.run, /github-actions\[bot\]/);
  assert.match(skip.run, /after_open=true/);
  const record = workflow.jobs['ocr-review'].steps.find((step) => step.name === 'Record the completed review');
  assert.match(record.if, /steps\.ocr\.outcome == 'success'/);
  assert.match(record.if, /comments_failed == '0'/);
  assert.match(record.if, /comments_routed == '0'/);
  assert.match(record.run, /<!-- ocr-reviewed -->/);
});

test('a fork head is not reviewed by the automatic run', () => {
  // The run holds a write-scoped token and the API key secret, and a
  // synchronize event lets a fork author re-arm it on every push. The
  // automatic review therefore stays inside this repository.
  const skip = stepById('skip');
  assert.match(skip.env.PR_HEAD_REPO, /github\.event\.pull_request\.head\.repo\.full_name/);
  assert.match(skip.env.REPOSITORY, /github\.repository/);
  assert.match(skip.run, /PR_HEAD_REPO.*!=.*REPOSITORY/);
});

test('a hold marker in the title skips the review whatever its case', () => {
  const skip = stepById('skip');
  // The old job-level condition used contains(), which ignores case. The
  // shell match that replaced it did not, so "wip: feature" started a full
  // review that the old workflow skipped. The hold check has to stay a
  // case-insensitive expression for that reason.
  const titleHolds = skip.env.PR_TITLE_HOLDS;
  assert.ok(titleHolds, 'the skip step needs the hold-marker decision');
  const markers = [...titleHolds.matchAll(/contains\(github\.event\.pull_request\.title, '([^']+)'\)/g)]
    .map((match) => match[1]);
  assert.deepEqual(markers, ['HOLD', 'WIP']);
  assert.match(skip.run, /PR_TITLE_HOLDS/);
  assert.doesNotMatch(skip.run, /\*HOLD\*/, 'a shell glob would match the case the old expression ignored');

  // GitHub compares strings without case, so the markers match in any case.
  const holds = (title) => markers.some((marker) => title.toLowerCase().includes(marker.toLowerCase()));
  for (const title of ['HOLD: work in progress', 'wip: feature', 'Hold: investigation', 'WIP', 'hold']) {
    assert.ok(holds(title), `"${title}" should skip the review`);
  }
  for (const title of ['Add a feature', 'Ship the fix', 'Refactor the map layer']) {
    assert.ok(!holds(title), `"${title}" should not skip the review`);
  }
});

test('a manual /ocr run reports a commit status on the pull request head', () => {
  assert.equal(workflow.permissions.statuses, 'write');

  const pending = steps.find((step) => step.name === 'Mark the manual review as pending on the PR head');
  assert.ok(pending, 'a comment run needs a pending status');
  assert.equal(pending.if, "github.event_name == 'issue_comment'");
  assert.match(pending.with.script, /state: 'pending'/);
  assert.match(pending.with.script, /context: 'ocr-review'/);

  const final = steps.find((step) => step.name === 'Report the ocr-review status on the PR head');
  assert.ok(final, 'a comment run needs a final status');
  assert.equal(final.if, "always() && github.event_name == 'issue_comment'");
  assert.equal(final.env.HEAD_SHA, '${{ steps.pr-refs.outputs.head_sha }}');
  assert.equal(final.env.GATE_OUTCOME, '${{ steps.ocr-gate.outcome }}');
  assert.match(final.env.RUN_URL, /actions\/runs\/\$\{\{ github\.run_id \}\}/);
  assert.match(final.with.script, /createCommitStatus/);
  assert.match(final.with.script, /context: 'ocr-review'/);
  assert.match(final.with.script, /GATE_OUTCOME === 'success' \? 'success' : 'failure'/);
  // A status API failure must never turn a finished review into a failed job.
  assert.match(final.with.script, /core\.warning\(`OCR status failed/);
});

test('the review model, budget, and merge gate stay configured', () => {
  const ocr = stepById('ocr');
  assert.equal(ocr.uses, 'alibaba/open-code-review@357c3f09a264563ab64d8f4fc3b25b186cd3c4a4');
  assert.equal(ocr.with.llm_model, "${{ vars.OCR_LLM_MODEL || 'deepseek-v4.1-flash' }}");
  assert.equal(ocr.with.llm_url, "${{ vars.OCR_LLM_URL || 'https://opencode.ai/inference/go/v1/responses' }}");
  assert.equal(ocr.with.llm_protocol, "${{ vars.OCR_LLM_PROTOCOL || 'openai-responses' }}");
  assert.equal(ocr.with.effort, 'low');
  assert.equal(ocr.with.max_tokens_budget, '650000');
  assert.equal(ocr.with.incremental, 'true');
  assert.equal(ocr.with.llm_auth_token, '${{ secrets.OPENCODE_API_KEY }}');
});

test('the gate receives the head, the PR number, and the posting outcome it checks', () => {
  const gate = stepById('ocr-gate');
  // pull_request_target has no pr-refs step, so the head comes from the payload.
  assert.equal(gate.env.GATE_HEAD_SHA, '${{ github.event.pull_request.head.sha || steps.pr-refs.outputs.head_sha }}');
  assert.equal(gate.env.GATE_PR_NUMBER, '${{ github.event.pull_request.number || github.event.issue.number }}');
  assert.equal(gate.env.OCR_COMMENTS_FAILED, '${{ steps.ocr.outputs.comments_failed }}');
  assert.equal(gate.env.OCR_COMMENTS_ROUTED, '${{ steps.ocr.outputs.comments_routed }}');
});

test('the digest tells authors how to clear each open thread', () => {
  const digest = stepById('ocr-digest');
  assert.match(digest.with.script, /open an issue/);
  assert.match(digest.with.script, /high or critical/);
  assert.match(digest.with.script, /fix commit/);
});

test('the embedded github-script bodies parse', () => {
  // skipcq: JS-0057, JS-0241 -- AsyncFunction is required to syntax-check embedded github-script bodies.
  const AsyncFunction = Object.getPrototypeOf(async function asyncSyntaxProbe() { await Promise.resolve(); }).constructor;
  for (const step of steps.filter((candidate) => candidate.uses?.startsWith('actions/github-script@'))) {
    assert.doesNotThrow(
      () => new AsyncFunction('github', 'context', 'core', 'require', step.with.script),
      `the script in "${step.name}" should parse`,
    );
  }
});

// ---- Merge gate behaviour ----
//
// The gate script runs here for real, with a fake GitHub client, a fake
// result file, and fake file contents. That is what pins the rules: the text
// of the script alone cannot show that a resolved high thread still blocks.

const HEAD = 'b'.repeat(40);
const ORIGIN = 'a'.repeat(40);
const FILE = 'src/lib/forecast.js';
const gateStep = stepById('ocr-gate');
const AsyncFunction = Object.getPrototypeOf(async function asyncGateProbe() { await Promise.resolve(); }).constructor;

// Blob ids of a file at the finding's commit and at head. A missing key is a
// path that does not exist at that commit.
const SAME = { [`${FILE}@${ORIGIN}`]: 'old-blob', [`${FILE}@${HEAD}`]: 'old-blob' };
const CHANGED = { [`${FILE}@${ORIGIN}`]: 'old-blob', [`${FILE}@${HEAD}`]: 'new-blob' };
const REMOVED = { [`${FILE}@${ORIGIN}`]: 'old-blob' };

// A review comment's diff hunk. Its new-side lines (context and added) are the
// flagged lines: the code the finding was written about.
const HUNK = [
  '@@ -10,3 +10,3 @@',
  ' const a = 1;',
  '-if (ok) return;',
  '+if (!ok) return;',
  ' const b = 2;',
].join('\n');
const FLAGGED_TEXT = 'const a = 1;\nif (!ok) return;\nconst b = 2;\n';
const NEW_HEAD_BLOB = 'head-blob';

const botThread = ({
  path = FILE,
  severity = 'high',
  resolved = false,
  originOid = ORIGIN,
  login = 'github-actions',
  typename = 'Bot',
  body,
  diffHunk = '',
} = {}) => ({
  id: `thread-${path}-${severity}-${resolved}-${originOid}`,
  isResolved: resolved,
  path,
  comments: {
    nodes: [{
      body: body ?? `<!-- ocr-1700000000-1-abcdef0123 -->\n![bug · ${severity}](https://img.shields.io/badge/bug-${severity}-red)\n\nThe guard is missing.`,
      author: { login, __typename: typename },
      originalCommit: { oid: originOid },
      diffHunk,
    }],
  },
});

const finding = (severity, filePath = FILE) => ({
  path: filePath,
  line: 10,
  severity,
  category: 'bug',
  content: 'The guard is missing.',
});

// The git tree of a commit, built from `contents`. Each key `path@ref` is a
// blob at that commit. Tree ids are `commit|directory`, so a directory listing
// answers with its entries and sub-directories, the way the git data API does.
function treeEntries(contents, ref, dir) {
  const prefix = dir ? `${dir}/` : '';
  const entries = new Map();
  for (const key of Object.keys(contents)) {
    const at = key.lastIndexOf('@');
    const filePath = key.slice(0, at);
    if (key.slice(at + 1) !== ref || !filePath.startsWith(prefix)) continue;
    const [name, ...rest] = filePath.slice(prefix.length).split('/');
    entries.set(name, rest.length === 0
      ? { path: name, type: 'blob', sha: contents[key] }
      : { path: name, type: 'tree', sha: `${ref}|${prefix}${name}` });
  }
  return [...entries.values()];
}

// A fake GitHub client. `contents` maps `path@ref` to a blob id; a missing key
// is a path absent at that ref. `tooLarge` makes the contents API refuse every
// file, the way it refuses a file over 1 MB. The gate must not depend on it.
// `commitErrors` maps a commit id to the HTTP status its lookup fails with, so
// a 404 can stand for a commit a force-push removed.
function fakeGithub({ pages, contents, apiError, tooLarge, truncated = '', commitErrors = {}, blobs = {}, blobErrors = {}, changedFiles = [{ filename: FILE }], filesError, calls }) {
  const readPage = (cursor) => pages[cursor ? Number(cursor) : 0];
  const failIfBroken = () => {
    if (apiError) throw Object.assign(new Error('Server Error'), { status: 500 });
  };
  return {
    graphql: async (_query, variables) => {
      calls.graphql += 1;
      return { repository: { pullRequest: { reviewThreads: readPage(variables.cursor) } } };
    },
    rest: {
      pulls: {
        listFiles: async ({ page, per_page: perPage }) => {
          if (filesError) throw Object.assign(new Error('Server Error'), { status: 500 });
          return { data: changedFiles.slice((page - 1) * perPage, page * perPage) };
        },
      },
      repos: {
        getContent: async ({ path, ref }) => {
          calls.contents += 1;
          if (tooLarge) throw Object.assign(new Error('This file is too large to be retrieved'), { status: 403 });
          failIfBroken();
          const key = `${path}@${ref}`;
          if (!(key in contents)) throw Object.assign(new Error('Not Found'), { status: 404 });
          return { data: { sha: contents[key] } };
        },
      },
      git: {
        getCommit: async ({ commit_sha: commitSha }) => {
          calls.commits += 1;
          failIfBroken();
          if (commitErrors[commitSha]) {
            throw Object.assign(new Error('No commit found for the requested SHA'), { status: commitErrors[commitSha] });
          }
          return { data: { tree: { sha: `${commitSha}|` } } };
        },
        getBlob: async ({ file_sha: fileSha }) => {
          calls.blobs += 1;
          failIfBroken();
          if (blobErrors[fileSha]) {
            throw Object.assign(new Error('Server Error'), { status: blobErrors[fileSha] });
          }
          if (!(fileSha in blobs)) throw Object.assign(new Error('Not Found'), { status: 404 });
          return { data: { content: Buffer.from(blobs[fileSha], 'utf8').toString('base64'), encoding: 'base64' } };
        },
        getTree: async ({ tree_sha: treeSha }) => {
          calls.trees += 1;
          failIfBroken();
          const [ref, dir] = treeSha.split('|');
          // A truncated listing is cut short by GitHub: it carries only part
          // of the directory, and the flag says so. `truncated` names the one
          // commit whose listings are cut short.
          if (truncated && ref === truncated) return { data: { tree: [], truncated: true } };
          return { data: { tree: treeEntries(contents, ref, dir), truncated: false } };
        },
      },
    },
  };
}

const gateEnv = ({ outcome = 'success', skipped = 'false', afterOpen = 'false', failed = '0', routed = '0' } = {}) => ({
  OCR_OUTCOME: outcome,
  OCR_SKIPPED: skipped,
  OCR_AFTER_OPEN: afterOpen,
  OCR_COMMENTS_FAILED: failed,
  OCR_COMMENTS_ROUTED: routed,
  GATE_HEAD_SHA: HEAD,
  GATE_PR_NUMBER: '42',
});

// Sets the gate's env for one run and restores whatever was there before.
async function withEnv(env, run) {
  const previous = Object.keys(env).map((key) => [key, process.env[key]]);
  Object.assign(process.env, env);
  try {
    return await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function runGate(options = {}) {
  const {
    result = { comments: [] },
    threads = [],
    pages,
    contents = SAME,
    apiError = false,
    tooLarge = false,
    truncated = '',
    commitErrors = {},
    blobs = {},
    blobErrors = {},
    changedFiles,
    filesError,
  } = options;
  const calls = { graphql: 0, contents: 0, commits: 0, trees: 0, blobs: 0 };
  const failures = [];
  const fakeFs = { readFileSync: () => (typeof result === 'string' ? result : JSON.stringify(result)) };
  const github = fakeGithub({
    pages: pages ?? [{ nodes: threads, pageInfo: { hasNextPage: false, endCursor: null } }],
    contents,
    apiError,
    tooLarge,
    truncated,
    commitErrors,
    blobs,
    blobErrors,
    changedFiles,
    filesError,
    calls,
  });
  const core = { info() {}, warning() {}, setFailed: (message) => failures.push(message) };
  const context = { repo: { owner: 'example-owner', repo: 'example-repo' } };
  const fakeRequire = (name) => (name === 'fs' ? fakeFs : requireFromHere(name));
  await withEnv(gateEnv(options), () => new AsyncFunction(
    'github', 'context', 'core', 'require', gateStep.with.script,
  )(github, context, core, fakeRequire));
  return { failures, calls };
}

test('a push after the opening review passes without a model result', async () => {
  const { failures } = await runGate({ skipped: 'true', afterOpen: 'true', outcome: 'skipped' });
  assert.deepEqual(failures, []);
});

test('a clean review passes the gate', async () => {
  const { failures } = await runGate();
  assert.deepEqual(failures, []);
});

test('a completed review with only medium findings passes the gate', async () => {
  // Medium and lower findings block through the branch ruleset's thread
  // resolution, not through this check. Once the review has completed and
  // every finding was posted as a thread, the check passes.
  const { failures } = await runGate({ result: { comments: [finding('medium')] } });
  assert.deepEqual(failures, []);
});

test('a high or critical finding in this run fails the gate', async () => {
  for (const severity of ['high', 'critical']) {
    const { failures } = await runGate({ result: { comments: [finding(severity)] } });
    assert.equal(failures.length, 1, `${severity} must fail the check`);
  }
});

test('a resolved high thread still blocks the head when the review does not report it again', async () => {
  // The model may stay silent on a rerun. Resolving the thread must not be
  // what clears the check.
  const { failures } = await runGate({ threads: [botThread({ resolved: true })], contents: SAME });
  assert.equal(failures.length, 1);
});

test('a push after the opening review keeps high threads blocking until the file changes', async () => {
  const after = { skipped: 'true', afterOpen: 'true', outcome: 'skipped' };
  const unchanged = await runGate({ ...after, threads: [botThread({ resolved: true })], contents: SAME });
  assert.equal(unchanged.failures.length, 1);
  const changed = await runGate({ ...after, threads: [botThread()], contents: CHANGED });
  assert.deepEqual(changed.failures, []);
});

test('a rerun of the same head keeps an unfixed high thread blocking', async () => {
  // The finding was posted on this very head, so no commit has come after it.
  const { failures } = await runGate({
    threads: [botThread({ originOid: HEAD })],
    contents: { [`${FILE}@${HEAD}`]: 'old-blob' },
  });
  assert.equal(failures.length, 1);
});

test('a trivial follow-up commit that leaves the flagged file alone does not clear a high thread', async () => {
  const { failures } = await runGate({ threads: [botThread()], contents: SAME });
  assert.equal(failures.length, 1);
});

test('a later commit that changed the flagged file clears a high thread', async () => {
  const { failures } = await runGate({ threads: [botThread()], contents: CHANGED });
  assert.deepEqual(failures, []);
});

test('a flagged file that a later commit removed or renamed counts as changed', async () => {
  const { failures } = await runGate({ threads: [botThread()], contents: REMOVED });
  assert.deepEqual(failures, []);
});

test('a critical thread follows the same rule as a high one', async () => {
  const { failures } = await runGate({ threads: [botThread({ severity: 'critical' })], contents: SAME });
  assert.equal(failures.length, 1);
});

test('a thread a human wrote, even with the marker, is not trusted', async () => {
  const { failures } = await runGate({
    threads: [botThread({ login: 'someone', typename: 'User' })],
    contents: SAME,
  });
  assert.deepEqual(failures, []);
});

test('a bot thread that is medium stays out of this check', async () => {
  const { failures, calls } = await runGate({ threads: [botThread({ severity: 'medium' })], contents: SAME });
  assert.deepEqual(failures, []);
  // A medium thread never reaches the file check, so the gate reads no
  // commit and no tree for it. The contents API count alone was vacuous.
  assert.equal(calls.contents, 0);
  assert.equal(calls.commits, 0);
  assert.equal(calls.trees, 0);
});

test('high threads on every page of review threads are checked', async () => {
  const { failures } = await runGate({
    pages: [
      { nodes: [botThread({ severity: 'medium' })], pageInfo: { hasNextPage: true, endCursor: '1' } },
      { nodes: [botThread({ severity: 'high', path: 'src/lib/other.js' })], pageInfo: { hasNextPage: false, endCursor: null } },
    ],
    contents: { ...CHANGED, [`src/lib/other.js@${ORIGIN}`]: 'a', [`src/lib/other.js@${HEAD}`]: 'a' },
    changedFiles: [{ filename: FILE }, { filename: 'src/lib/other.js' }],
  });
  assert.equal(failures.length, 1);
});

test('two high threads on one file walk each commit\'s tree once', async () => {
  const single = await runGate({ threads: [botThread()], contents: CHANGED });
  const { failures, calls } = await runGate({
    threads: [botThread(), botThread({ resolved: true })],
    contents: CHANGED,
  });
  assert.deepEqual(failures, []);
  // One commit read per distinct commit, and the directory walk is not
  // repeated for the second thread on the same file.
  assert.equal(calls.commits, 2);
  assert.equal(calls.trees, single.calls.trees);
});

test('a high thread whose file contents cannot be read fails closed', async () => {
  const { failures } = await runGate({ threads: [botThread()], apiError: true });
  assert.equal(failures.length, 1);
});

test('a later commit that changed a flagged file over 1 MB clears a high thread', async () => {
  // The contents API refuses files over 1 MB. The gate compares git blob ids
  // from the commit trees instead, so size must not leave the thread unfixed.
  const { failures, calls } = await runGate({ threads: [botThread()], contents: CHANGED, tooLarge: true });
  assert.deepEqual(failures, []);
  assert.equal(calls.contents, 0, 'the gate must not depend on the contents API');
});

test('a truncated tree listing fails closed instead of reading a file as absent', async () => {
  // GitHub caps a tree listing and marks it truncated. A flagged file missing
  // from a truncated listing may only be past the cap, so it must not read as
  // removed. The thread stays unfixed.
  // Only the head listing is cut short. The origin listing is complete, so
  // the file reads as present there and missing at head.
  const { failures } = await runGate({ threads: [botThread()], contents: CHANGED, truncated: HEAD });
  assert.equal(failures.length, 1);
});

test('a high thread on a file outside the pull request diff no longer blocks', async () => {
  const { failures } = await runGate({ threads: [botThread()], contents: SAME, changedFiles: [{ filename: 'CHANGELOG.md' }] });
  assert.deepEqual(failures, []);
});

test('a renamed or later-page file stays part of the diff', async () => {
  const renamed = [{ filename: 'src/lib/renamed.js', previous_filename: FILE }];
  const paged = [...Array.from({ length: 100 }, (_, i) => ({ filename: `docs/${i}.md` })), { filename: FILE }];
  for (const changedFiles of [renamed, paged]) {
    const { failures } = await runGate({ threads: [botThread()], contents: SAME, changedFiles });
    assert.equal(failures.length, 1);
  }
});

test('an unreadable or capped file list keeps the thread blocking', async () => {
  const capped = Array.from({ length: 3000 }, (_, i) => ({ filename: `docs/${i}.md` }));
  for (const options of [{ filesError: true }, { changedFiles: capped }]) {
    const { failures } = await runGate({ threads: [botThread()], contents: SAME, ...options });
    assert.equal(failures.length, 1);
    assert.match(String(failures[0]), /complete pull request file list/);
    assert.match(String(failures[0]), /high/i);
  }
});

test('a flagged file over 1 MB that no later commit changed stays unfixed', async () => {
  const { failures } = await runGate({ threads: [botThread()], contents: SAME, tooLarge: true });
  assert.equal(failures.length, 1);
});

test('a medium-or-higher finding that could not be posted inline fails the gate', async () => {
  const { failures } = await runGate({
    result: { comments: [finding('medium')] },
    failed: '1',
  });
  assert.equal(failures.length, 1);
});

test('a missing posting count fails closed when a medium finding exists', async () => {
  // An action output that arrives empty is not a zero: it is unknown.
  const { failures } = await runGate({
    result: { comments: [finding('medium')] },
    failed: '',
  });
  assert.equal(failures.length, 1);
});

test('a finding routed to the summary instead of an inline thread fails the gate', async () => {
  const { failures } = await runGate({
    result: { comments: [finding('medium')] },
    routed: '1',
  });
  assert.equal(failures.length, 1);
});

test('an unposted low finding alone does not fail the gate', async () => {
  const { failures } = await runGate({
    result: { comments: [finding('low')] },
    failed: '1',
  });
  assert.deepEqual(failures, []);
});

test('an incomplete review fails the gate', async () => {
  const { failures } = await runGate({ outcome: 'failure' });
  assert.equal(failures.length, 1);
});

test('an unreadable result file fails the gate', async () => {
  const { failures } = await runGate({ result: '{not json' });
  assert.equal(failures.length, 1);
});

test('a skipped revision passes without reading threads', async () => {
  const { failures, calls } = await runGate({ skipped: 'true', threads: [botThread()] });
  assert.deepEqual(failures, []);
  assert.equal(calls.graphql, 0);
});

test('a flagged file absent at the finding\'s commit counts as changed once a later commit adds it', async () => {
  // A missing path at the finding's commit is not a permanent block: the
  // path's content differs at head, so the file has changed since.
  const { failures } = await runGate({
    threads: [botThread()],
    contents: { [`${FILE}@${HEAD}`]: 'new-blob' },
  });
  assert.deepEqual(failures, []);
});

test('a path absent at both commits stays unfixed', async () => {
  const { failures } = await runGate({ threads: [botThread()], contents: {} });
  assert.equal(failures.length, 1);
});

test('a force-push that removed the finding\'s commit does not hold a high thread forever', async () => {
  // The git data API answers 404 for a commit that is no longer reachable.
  // The file is then treated as absent at that commit, so a head that now
  // has the file counts as changed and the thread clears.
  const { failures } = await runGate({
    threads: [botThread()],
    contents: { [`${FILE}@${HEAD}`]: 'new-blob' },
    commitErrors: { [ORIGIN]: 404 },
  });
  assert.deepEqual(failures, []);
});

test('a removed finding commit with the file also absent at head stays unfixed', async () => {
  const { failures } = await runGate({
    threads: [botThread()],
    contents: {},
    commitErrors: { [ORIGIN]: 404 },
  });
  assert.equal(failures.length, 1);
});

test('a server error reading the finding\'s commit still leaves the thread unfixed', async () => {
  // Only a 404 means absent. Any other failure cannot prove the file changed,
  // so the gate fails closed even when head has a different blob.
  const { failures } = await runGate({
    threads: [botThread()],
    contents: CHANGED,
    commitErrors: { [ORIGIN]: 500 },
  });
  assert.equal(failures.length, 1);
});

test('the gate reads each review thread\'s diff hunk for the 404 fallback', () => {
  assert.match(gateStep.with.script, /nodes \{ body author \{ __typename login \} originalCommit \{ oid \} diffHunk \}/);
});

test('a force-pushed finding commit keeps a high thread blocking while its flagged lines are still at head', async () => {
  // The finding's commit is gone (404), so the file cannot be compared by
  // blob. The review comment's hunk stands in: every flagged line is still
  // in the head file, so the flagged code is unchanged and the thread blocks.
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: FLAGGED_TEXT },
  });
  assert.equal(failures.length, 1);
});

test('a force-pushed finding commit clears a high thread once its flagged lines are gone from head', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: 'const x = 9;\nreturn;\n' },
  });
  assert.deepEqual(failures, []);
});

test('a force-pushed finding commit clears a high thread when a flagged line changed at head', async () => {
  // Only one of the three flagged lines was rewritten. The flagged code no
  // longer matches the hunk, so the author changed it and the thread clears.
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: 'const a = 1;\nif (ok && extra) return;\nconst b = 2;\n' },
  });
  assert.deepEqual(failures, []);
});

test('a force-pushed finding commit clears a high thread when only the indentation was fixed', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: 'const a = 1;\n  if (!ok) return;\nconst b = 2;\n' },
  });
  assert.deepEqual(failures, []);
});

test('a force-pushed finding commit with a CRLF head file still blocks unchanged lines', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: FLAGGED_TEXT.replace(/\n/g, '\r\n') },
  });
  assert.equal(failures.length, 1);
});

test('a force-pushed finding commit clears a high thread when the flagged file is gone at head', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: {},
    commitErrors: { [ORIGIN]: 404 },
  });
  assert.deepEqual(failures, []);
});

test('a force-pushed finding commit with no usable hunk keeps the existing rule', async () => {
  // No hunk: the file's blob at head differs from the missing blob at the
  // gone commit, so the current rule still clears it.
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: '' })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: FLAGGED_TEXT },
  });
  assert.deepEqual(failures, []);
});

test('a hunk with only blank or removed lines is not usable and keeps the existing rule', async () => {
  const onlyRemoved = '@@ -1,2 +1,1 @@\n-old line\n \n';
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: onlyRemoved })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: 'old line\n' },
  });
  assert.deepEqual(failures, []);
});

test('a hunk fallback whose head file cannot be read fails closed', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    blobs: { [NEW_HEAD_BLOB]: 'const x = 9;\n' },
    blobErrors: { [NEW_HEAD_BLOB]: 500 },
  });
  assert.equal(failures.length, 1);
});

test('a hunk fallback on a truncated head tree fails closed', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404 },
    truncated: HEAD,
    blobs: { [NEW_HEAD_BLOB]: 'const x = 9;\n' },
  });
  assert.equal(failures.length, 1);
});

test('a hunk fallback with a head commit that errors fails closed', async () => {
  const { failures } = await runGate({
    threads: [botThread({ diffHunk: HUNK })],
    contents: { [`${FILE}@${HEAD}`]: NEW_HEAD_BLOB },
    commitErrors: { [ORIGIN]: 404, [HEAD]: 500 },
    blobs: { [NEW_HEAD_BLOB]: 'const x = 9;\n' },
  });
  assert.equal(failures.length, 1);
});

test('a failed post fails the gate when a medium finding exists, because the counts do not say which finding failed', async () => {
  // comments_failed and comments_routed are totals across severities. One
  // failed post could be the medium finding, which would then have no thread
  // to block the merge, so the gate cannot pass it.
  const { failures } = await runGate({
    result: { comments: [finding('medium'), finding('low')] },
    failed: '1',
  });
  assert.equal(failures.length, 1);
});

test('an unknown posting count is not reported as a number', async () => {
  const { failures } = await runGate({
    result: { comments: [finding('medium')] },
    failed: '',
  });
  assert.equal(failures.length, 1);
  assert.doesNotMatch(failures[0], /Infinity/);
});

// ---- Digest behaviour ----

async function runDigest(result) {
  const posted = [];
  const github = {
    rest: {
      issues: {
        listComments: async () => ({ data: [] }),
        createComment: async ({ body }) => { posted.push(body); },
        updateComment: async ({ body }) => { posted.push(body); },
      },
    },
  };
  const core = { info() {}, warning() {}, setFailed() {} };
  const context = { repo: { owner: 'example-owner', repo: 'example-repo' }, payload: {} };
  const fakeFs = { readFileSync: () => JSON.stringify(result) };
  const fakeRequire = (name) => (name === 'fs' ? fakeFs : requireFromHere(name));
  await withEnv({
    OCR_OUTCOME: 'success',
    DIGEST_PR_NUMBER: '42',
    DIGEST_HEAD_SHA: HEAD,
    DIGEST_PAYLOAD_SHA: HEAD,
    DIGEST_RUN_URL: 'https://example.invalid/run/1',
  }, () => new AsyncFunction(
    'github', 'context', 'core', 'require', stepById('ocr-digest').with.script,
  )(github, context, core, fakeRequire));
  return posted;
}

test('the digest shows the finding text OCR writes, which is in content', async () => {
  // OCR results carry the finding text in `content`, not `message`, `title`,
  // or `body`. Reading only the latter left every line "(see inline thread)".
  const [body] = await runDigest({
    summary: { files_reviewed: 1 },
    groups: [],
    comments: [finding('high')],
  });
  assert.match(body, /The guard is missing\./);
  assert.doesNotMatch(body, /\(see inline thread\)/);
});
