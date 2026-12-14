const SHA_PATTERN = /^[0-9a-f]{40}$/;
const LINE_PATTERN = /^stable\/(\d+)\.x$/;

/** Validate the selected production line and current branch SHA. */
const validateLine = ({ line, stableSha }) => {
  const lineMatch = String(line ?? '').match(LINE_PATTERN);
  const problems = [
    !lineMatch && 'target must be an explicit stable/N.x line',
    !SHA_PATTERN.test(String(stableSha ?? '')) && 'current stable line did not resolve to a full commit SHA',
  ].filter(Boolean);
  return { problems, expectedMajor: Number(lineMatch?.[1]) };
};

/** Validate that the staging artifact describes the exact stable candidate and successful checks. */
const validateEvidence = ({ line, stableSha, evidence, run, expectedMajor }) => {
  const version = String(evidence?.package_version ?? '');
  const versionMatch = version.match(/^(\d+)\.(\d+)\.0$/);
  return [
    (!evidence || evidence.schema !== 1) && 'staging evidence is missing or has an unsupported schema',
    (evidence?.source_ref !== line) && `staging evidence ref must be ${line}`,
    (!SHA_PATTERN.test(String(evidence?.source_sha ?? ''))) && 'staging evidence has no full candidate SHA',
    (evidence?.source_sha !== stableSha) && 'stable line has moved since the candidate was staged',
    (evidence?.run_id !== String(run?.id ?? '')) && 'staging artifact does not belong to the requested workflow run',
    (evidence?.tests_passed !== true) && 'staging evidence does not attest passing tests',
    (evidence?.smoke_passed !== true) && 'staging evidence does not attest a passing deployed smoke check',
    (!versionMatch || Number(versionMatch[1]) !== expectedMajor) && `staged package version must be X.Y.0 on the ${line} major`,
  ].filter(Boolean);
};

/** Validate that the evidence came from a successful staging workflow defined on the default branch. */
const validateRun = (run) => [
  (run?.path !== '.github/workflows/deploy-staging.yml') && 'requested run is not Deploy | Staging',
  (run?.event !== 'workflow_dispatch') && 'staging evidence must come from a manual rehearsal run',
  ((run?.status !== 'completed' || run?.conclusion !== 'success')) && 'staging workflow has not completed successfully',
  (!run?.head_branch || run.head_branch !== run.default_branch) && 'staging workflow definition must come from the repository default branch',
].filter(Boolean);

/** Validate that successful staging evidence is for the exact candidate about to be released. */
export const evaluateStableReleaseReadiness = ({ line, stableSha, evidence, run, blockers = [] }) => {
  const { problems: lineProblems, expectedMajor } = validateLine({ line, stableSha });
  const problems = [
    ...lineProblems,
    ...validateEvidence({ line, stableSha, evidence, run, expectedMajor }),
    ...validateRun(run),
    blockers.length > 0 && `${blockers.length} open release blocker(s) remain`,
  ].filter(Boolean);
  return { ready: problems.length === 0, problems };
};
