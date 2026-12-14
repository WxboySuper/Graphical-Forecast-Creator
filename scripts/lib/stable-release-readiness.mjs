const SHA_PATTERN = /^[0-9a-f]{40}$/;
const LINE_PATTERN = /^stable\/(\d+)\.x$/;

/** Validate that successful staging evidence is for the exact candidate about to be released. */
export const evaluateStableReleaseReadiness = ({ line, stableSha, evidence, run, blockers = [] }) => {
  const problems = [];
  const lineMatch = String(line ?? '').match(LINE_PATTERN);
  if (!lineMatch) problems.push('target must be an explicit stable/N.x line');
  if (!SHA_PATTERN.test(String(stableSha ?? ''))) problems.push('current stable line did not resolve to a full commit SHA');

  if (!evidence || evidence.schema !== 1) problems.push('staging evidence is missing or has an unsupported schema');
  if (evidence?.source_ref !== line) problems.push(`staging evidence ref must be ${line}`);
  if (!SHA_PATTERN.test(String(evidence?.source_sha ?? ''))) problems.push('staging evidence has no full candidate SHA');
  if (evidence?.source_sha !== stableSha) problems.push('stable line has moved since the candidate was staged');
  if (evidence?.run_id !== String(run?.id ?? '')) problems.push('staging artifact does not belong to the requested workflow run');
  if (evidence?.tests_passed !== true) problems.push('staging evidence does not attest passing tests');
  if (evidence?.smoke_passed !== true) problems.push('staging evidence does not attest a passing deployed smoke check');

  const expectedMajor = Number(lineMatch?.[1]);
  const version = String(evidence?.package_version ?? '');
  const versionMatch = version.match(/^(\d+)\.(\d+)\.0$/);
  if (!versionMatch || Number(versionMatch[1]) !== expectedMajor) {
    problems.push(`staged package version must be X.Y.0 on the ${line} major`);
  }

  if (run?.path !== '.github/workflows/deploy-staging.yml') problems.push('requested run is not Deploy | Staging');
  if (run?.event !== 'workflow_dispatch') problems.push('staging evidence must come from a manual rehearsal run');
  if (run?.status !== 'completed' || run?.conclusion !== 'success') problems.push('staging workflow has not completed successfully');
  if (!run?.head_branch || run.head_branch !== run.default_branch) problems.push('staging workflow definition must come from the repository default branch');

  if (blockers.length) problems.push(`${blockers.length} open release blocker(s) remain`);
  return { ready: problems.length === 0, problems };
};
