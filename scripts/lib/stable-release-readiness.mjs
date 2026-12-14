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

/** Validate the staging artifact schema and stable-line reference. */
const validateEvidenceReference = ({ line, evidence }) => [
  (!evidence || evidence.schema !== 1) && 'staging evidence is missing or has an unsupported schema',
  (evidence?.source_ref !== line) && `staging evidence ref must be ${line}`,
].filter(Boolean);

/** Validate that the staging artifact names the exact current stable commit. */
const validateEvidenceCommit = ({ stableSha, evidence }) => [
  (!SHA_PATTERN.test(String(evidence?.source_sha ?? ''))) && 'staging evidence has no full candidate SHA',
  (evidence?.source_sha !== stableSha) && 'stable line has moved since the candidate was staged',
].filter(Boolean);

/** Validate that the staging artifact belongs to the requested workflow run. */
const validateEvidenceRun = ({ evidence, run }) => [
  (evidence?.run_id !== String(run?.id ?? '')) && 'staging artifact does not belong to the requested workflow run',
].filter(Boolean);

/** Validate that the staging artifact attests successful checks and a matching package version. */
const validateEvidenceResults = ({ line, evidence, expectedMajor }) => {
  const version = String(evidence?.package_version ?? '');
  const versionMatch = version.match(/^(\d+)\.(\d+)\.0$/);
  return [
    (evidence?.tests_passed !== true) && 'staging evidence does not attest passing tests',
    (evidence?.smoke_passed !== true) && 'staging evidence does not attest a passing deployed smoke check',
    (!versionMatch || Number(versionMatch[1]) !== expectedMajor) && `staged package version must be X.Y.0 on the ${line} major`,
  ].filter(Boolean);
};

/** Validate the staging workflow identity and its dispatch source. */
const validateRunIdentity = (run) => [
  (run?.path !== '.github/workflows/deploy-staging.yml') && 'requested run is not Deploy | Staging',
  (run?.event !== 'workflow_dispatch') && 'staging evidence must come from a manual rehearsal run',
].filter(Boolean);

/** Validate that the staging workflow succeeded and came from the default branch. */
const validateRunResult = (run) => [
  ((run?.status !== 'completed' || run?.conclusion !== 'success')) && 'staging workflow has not completed successfully',
  (!run?.head_branch || run.head_branch !== run.default_branch) && 'staging workflow definition must come from the repository default branch',
].filter(Boolean);

/** Validate that successful staging evidence is for the exact candidate about to be released. */
export const evaluateStableReleaseReadiness = ({ line, stableSha, evidence, run, blockers = [] }) => {
  const { problems: lineProblems, expectedMajor } = validateLine({ line, stableSha });
  const problems = [
    ...lineProblems,
    ...validateEvidenceReference({ line, evidence }),
    ...validateEvidenceCommit({ stableSha, evidence }),
    ...validateEvidenceRun({ evidence, run }),
    ...validateEvidenceResults({ line, evidence, expectedMajor }),
    ...validateRunIdentity(run),
    ...validateRunResult(run),
    blockers.length > 0 && `${blockers.length} open release blocker(s) remain`,
  ].filter(Boolean);
  return { ready: problems.length === 0, problems };
};
