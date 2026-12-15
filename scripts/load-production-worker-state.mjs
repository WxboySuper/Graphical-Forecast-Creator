import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const artifactName = 'production-worker-deployment-state';
const workflowFiles = ['deploy-main-to-vps.yml', 'deploy-workers.yml'];

/** Selects the newest persisted deployment state created by either production workflow. */
export function selectLatestWorkerStateArtifact(artifacts, completedRunIds) {
  const runs = new Set(completedRunIds);
  const candidates = artifacts
    .filter((artifact) => runs.has(artifact.workflow_run?.id))
    .sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at))
  const latest = candidates.at(-1);
  assert.ok(!latest?.expired, 'Latest Worker deployment state artifact expired; restore a current state artifact before planning production deployments');
  return latest;
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8' });
}

function completedWorkflowRunIds(repository, workflowFile) {
  const workflow = JSON.parse(gh(['api', `repos/${repository}/actions/workflows/${workflowFile}`]));
  const pages = JSON.parse(gh([
    'api', '--paginate', '--slurp',
    `repos/${repository}/actions/workflows/${workflow.id}/runs?status=completed&per_page=100`,
  ]));
  return pages.flatMap((page) => page.workflow_runs ?? []).map(({ id }) => id);
}

function latestArtifactRunId(repository, completedRunIds) {
  const pages = JSON.parse(gh([
    'api', '--paginate', '--slurp',
    `repos/${repository}/actions/artifacts?name=${artifactName}&per_page=100`,
  ]));
  const artifacts = pages.flatMap((page) => page.artifacts ?? []);
  return selectLatestWorkerStateArtifact(artifacts, completedRunIds)?.workflow_run.id;
}

function downloadWorkerState(repository, runId, outputFile) {
  const downloadDir = join(tmpdir(), `production-worker-state-${process.env.GITHUB_RUN_ID || 'local'}`);
  rmSync(downloadDir, { recursive: true, force: true });
  mkdirSync(downloadDir, { recursive: true });
  try {
    gh(['run', 'download', String(runId), '--repo', repository, '--name', artifactName, '--dir', downloadDir]);
    const stateFile = ['worker-state.json', 'state.json']
      .map((file) => join(downloadDir, file))
      .find(existsSync);
    assert.ok(stateFile, 'Worker deployment state artifact has no recognized state file');
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    assert.ok(state && typeof state === 'object' && !Array.isArray(state), 'Worker deployment state must be an object');
    writeFileSync(outputFile, `${JSON.stringify(state, null, 2)}\n`);
  } finally {
    rmSync(downloadDir, { recursive: true, force: true });
  }
}

function main() {
  const [outputFile] = process.argv.slice(2);
  assert.ok(outputFile, 'Pass the path where the latest Worker deployment state should be written');
  const repository = process.env.REPOSITORY;
  assert.ok(repository, 'REPOSITORY is required');
  mkdirSync(dirname(outputFile), { recursive: true });
  const completedRunIds = workflowFiles.flatMap((file) => completedWorkflowRunIds(repository, file));
  const runId = latestArtifactRunId(repository, completedRunIds);
  if (runId) downloadWorkerState(repository, runId, outputFile);
  else {
    process.stdout.write('No previous Worker state artifact exists; using an empty initial baseline.\n');
    writeFileSync(outputFile, '{}\n');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
