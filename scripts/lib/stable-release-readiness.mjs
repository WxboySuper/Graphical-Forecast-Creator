const SHA_PATTERN = /^[0-9a-f]{40}$/;
const LINE_PATTERN = /^stable\/(\d+)\.x$/;

/** Validate the selected production line format. */
const validateLineFormat = (line) => [
  !LINE_PATTERN.test(String(line ?? '')) && 'target must be an explicit stable/N.x line',
].filter(Boolean);

/** Validate the full commit SHA of the current stable head. */
const validateStableSha = (stableSha) => [
  !SHA_PATTERN.test(String(stableSha ?? '')) && 'current stable line did not resolve to a full commit SHA',
].filter(Boolean);

/** Read the production line's major version for candidate validation. */
const expectedMajorForLine = (line) => Number(String(line ?? '').match(LINE_PATTERN)?.[1]);

/** Validate the staging artifact schema. */
const validateEvidenceSchema = (evidence) => [
  (!evidence || evidence.schema !== 1) && 'staging evidence is missing or has an unsupported schema',
].filter(Boolean);

/** Validate the staging artifact's selected stable branch. */
const validateEvidenceRef = ({ line, evidence }) => [
  (evidence?.source_ref !== line) && `staging evidence ref must be ${line}`,
].filter(Boolean);

/** Validate the staging artifact SHA format. */
const validateEvidenceShaFormat = (evidence) => [
  (!SHA_PATTERN.test(String(evidence?.source_sha ?? ''))) && 'staging evidence has no full candidate SHA',
].filter(Boolean);

/** Validate that staging tested the exact current stable commit. */
const validateEvidenceShaMatch = ({ stableSha, evidence }) => [
  (evidence?.source_sha !== stableSha) && 'stable line has moved since the candidate was staged',
].filter(Boolean);

/** Validate that the staging artifact belongs to the requested workflow run. */
const validateEvidenceRun = ({ evidence, run }) => [
  (evidence?.run_id !== String(run?.id ?? '')) && 'staging artifact does not belong to the requested workflow run',
].filter(Boolean);

/** Validate that staging tests passed. */
const validateEvidenceTests = (evidence) => [
  (evidence?.tests_passed !== true) && 'staging evidence does not attest passing tests',
].filter(Boolean);

/** Validate that the deployed staging smoke check passed. */
const validateEvidenceSmoke = (evidence) => [
  (evidence?.smoke_passed !== true) && 'staging evidence does not attest a passing deployed smoke check',
].filter(Boolean);

/** Validate that the staged package version belongs to the selected stable major. */
const validateEvidenceVersion = ({ line, evidence, expectedMajor }) => {
  const version = String(evidence?.package_version ?? '');
  const versionMatch = version.match(/^(\d+)\.(\d+)\.0$/);
  return [
    (!versionMatch || Number(versionMatch[1]) !== expectedMajor) && `staged package version must be X.Y.0 on the ${line} major`,
  ].filter(Boolean);
};

/** Validate the staging workflow file identity. */
const validateRunWorkflow = (run) => [
  (run?.path !== '.github/workflows/deploy-staging.yml') && 'requested run is not Deploy | Staging',
].filter(Boolean);

/** Validate that staging was deliberately dispatched as a rehearsal. */
const validateRunEvent = (run) => [
  (run?.event !== 'workflow_dispatch') && 'staging evidence must come from a manual rehearsal run',
].filter(Boolean);

/** Validate that the staging workflow completed successfully. */
const validateRunConclusion = (run) => [
  ((run?.status !== 'completed' || run?.conclusion !== 'success')) && 'staging workflow has not completed successfully',
].filter(Boolean);

/** Validate that the staging workflow definition ran from the default branch. */
const validateRunBranch = (run) => [
  (!run?.head_branch || run.head_branch !== run.default_branch) && 'staging workflow definition must come from the repository default branch',
].filter(Boolean);

/** Validate that successful staging evidence is for the exact candidate about to be released. */
export const evaluateStableReleaseReadiness = ({ line, stableSha, evidence, run, blockers = [] }) => {
  const expectedMajor = expectedMajorForLine(line);
  const problems = [
    ...validateLineFormat(line),
    ...validateStableSha(stableSha),
    ...validateEvidenceSchema(evidence),
    ...validateEvidenceRef({ line, evidence }),
    ...validateEvidenceShaFormat(evidence),
    ...validateEvidenceShaMatch({ stableSha, evidence }),
    ...validateEvidenceRun({ evidence, run }),
    ...validateEvidenceTests(evidence),
    ...validateEvidenceSmoke(evidence),
    ...validateEvidenceVersion({ line, evidence, expectedMajor }),
    ...validateRunWorkflow(run),
    ...validateRunEvent(run),
    ...validateRunConclusion(run),
    ...validateRunBranch(run),
    blockers.length > 0 && `${blockers.length} open release blocker(s) remain`,
  ].filter(Boolean);
  return { ready: problems.length === 0, problems };
};
