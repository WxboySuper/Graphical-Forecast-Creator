import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { evaluateStableReleaseReadiness } from './lib/stable-release-readiness.mjs';

const repository = process.env.GITHUB_REPOSITORY;
const line = process.env.STABLE_LINE;
const stagingRunId = process.env.STAGING_RUN_ID;
const evidencePath = process.env.STAGING_EVIDENCE_PATH ?? 'staging-evidence/candidate.json';

if (!repository || !line || !stagingRunId) throw new Error('GITHUB_REPOSITORY, STABLE_LINE, and STAGING_RUN_ID are required.');

/** Read and parse a GitHub API endpoint through the authenticated gh CLI. */
const ghApi = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }));
const run = ghApi(`repos/${repository}/actions/runs/${encodeURIComponent(stagingRunId)}`);
const repo = ghApi(`repos/${repository}`);
const evidence = JSON.parse(readFileSync(evidencePath, 'utf8'));

const blockers = [];
for (let page = 1; ; page += 1) {
  const issues = ghApi(`repos/${repository}/issues?state=open&per_page=100&page=${page}`);
  blockers.push(...issues
    .filter((issue) => !issue.pull_request)
    .filter((issue) => issue.labels.some((label) => ['P0', 'Status: Blocked'].includes(label.name)))
    .map(({ number, title, labels }) => ({ number, title, labels: labels.map((label) => label.name) })));
  if (issues.length < 100) break;
}

run.default_branch = repo.default_branch;
const stableSha = process.env.STABLE_SHA;
const result = evaluateStableReleaseReadiness({
  line,
  stableSha,
  evidence,
  run,
  blockers,
});

if (!result.ready) {
  for (const problem of result.problems) console.error(`::error::Release readiness: ${problem}`);
  for (const blocker of blockers) console.error(`::error::Open blocker #${blocker.number}: ${blocker.title}`);
  process.exit(1);
}

console.log(`Release candidate is ready: ${line}@${evidence.source_sha} (${evidence.package_version}).`);
console.log(`Verified staging run: ${stagingRunId}; test and deployed smoke evidence passed.`);
console.log('No open issues labeled P0 or Status: Blocked were found. This check is read-only and does not publish a release.');
if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is required to report the validated candidate SHA.');
appendFileSync(process.env.GITHUB_OUTPUT, `candidate_sha=${stableSha}\n`);
