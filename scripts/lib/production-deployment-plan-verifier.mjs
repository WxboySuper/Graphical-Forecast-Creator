import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { migrationFilesFor, plannedFrontendWorkers } from './production-deployment-plan.mjs';

/** Checks the Stage A source identity and baseline state against deployment inputs. */
function verifyPlanIdentity({ plan, sourceRef, sourceSha, appVersion, releaseTag, deployAction, baselineState, scope }) {
  assert.equal(plan.schemaVersion, 1, 'Unsupported production plan version');
  assert.equal(plan.target, 'production', 'Plan target must be production');
  assert.equal(plan.scope, scope, 'Plan scope differs from the expected deployment scope');
  assert.equal(plan.source.ref, sourceRef, 'Plan source ref differs from the validated source');
  assert.equal(plan.source.sha, sourceSha, 'Plan source SHA differs from the checked out source');
  assert.equal(plan.source.version, appVersion, 'Plan version differs from the validated source version');
  assert.equal(plan.source.releaseTag, releaseTag, 'Plan release tag differs from the validated release tag');
  assert.equal(plan.deployAction, deployAction, 'Plan action differs from the validated deploy action');
  assert.deepEqual(plan.workerBaselines, baselineState, 'Plan Worker baselines differ from the Stage A artifact');
}

/** Verifies the manifest details and migration hashes for one planned D1 Worker. */
function verifyD1Worker(planned, manifest) {
  const current = manifest.workers.find(({ name }) => name === planned.name);
  assert.ok(current, `Planned Worker ${planned.name} is missing from the deployment manifest`);
  for (const key of ['config', 'd1Database', 'migrateBeforeDeploy', 'migrationsDir']) {
    assert.equal(planned[key] ?? null, current[key] ?? null, `${planned.name} ${key} differs from the approved plan`);
  }
  assert.deepEqual(planned.watchPaths, current.watchPaths, `${planned.name} watchPaths differ from the approved plan`);
  assert.deepEqual(planned.migrationFiles, migrationFilesFor(current), `${planned.name} migration files differ from the approved plan`);
}

/** Verifies the manifest details and source config for one planned frontend Worker. */
function verifyFrontendWorker(planned, manifest) {
  const current = manifest.workers.find(({ name }) => name === planned.name);
  assert.ok(current, `Planned frontend Worker ${planned.name} is missing from the deployment manifest`);
  assert.equal(current.deployPath, 'deploy-main-to-vps', `${planned.name} is not a frontend deployment`);
  assert.equal(planned.config, current.config, `${planned.name} config differs from the approved plan`);
  assert.deepEqual(planned.watchPaths, current.watchPaths, `${planned.name} watchPaths differ from the approved plan`);
  assert.ok(existsSync(planned.config), `${planned.name} config is missing from the selected source`);
}

/** Checks that the approved names exactly match their planned deployment entries. */
function verifyWorkerNames(plan, deployAction) {
  const plannedNames = plan.workerDeployments.map(({ name }) => name);
  assert.deepEqual(plan.workerNames, [...plan.workerDeployments, ...plan.frontendWorkers].map(({ name }) => name), 'Plan workerNames do not match the listed deployment set');
  assert.equal(new Set(plan.workerNames).size, plan.workerNames.length, 'Plan contains duplicate Workers');
  assert.equal(deployAction === 'live' || plan.workerNames.length === 0, true, 'Non-live actions cannot include Worker deployments');
  return plannedNames;
}

/** Checks the frontend set against the original Stage A selection inputs. */
function verifyFrontendSet({ plan, manifest, deployAction, scope, workerFrontendsEnabled, marketingAvailable }) {
  const expectedFrontends = scope === 'full'
    ? plannedFrontendWorkers({ manifest, deployAction, workerFrontendsEnabled, marketingAvailable })
    : [];
  assert.deepEqual(plan.frontendWorkers, expectedFrontends, 'Frontend Worker set differs from the Stage A selection');
}

/** Checks that non-Worker writes match the approved plan scope and action. */
function verifyOtherWrites(plan, deployAction, scope) {
  const vpsAction = scope === 'full' ? deployAction : 'none';
  assert.equal(plan.vps.deploy, vpsAction !== 'none', 'VPS plan does not match the deployment scope and action');
  assert.equal(plan.vps.action, vpsAction, 'VPS action differs from the deployment scope and action');
  assert.deepEqual(plan.sentrySourceMaps, {
    production: scope === 'full' && deployAction !== 'none',
    stagingPreview: scope === 'full' && deployAction === 'stage',
  }, 'Sentry source map writes differ from the deployment scope and action');
}

/** Rejects drift between the approved plan and the source or manifest used for deployment. */
export function verifyProductionDeploymentPlan({
  plan,
  manifest,
  sourceRef,
  sourceSha,
  appVersion,
  releaseTag,
  deployAction,
  baselineState,
  workerFrontendsEnabled = false,
  marketingAvailable = false,
  scope = 'full',
}) {
  verifyPlanIdentity({ plan, sourceRef, sourceSha, appVersion, releaseTag, deployAction, baselineState, scope });
  const plannedNames = verifyWorkerNames(plan, deployAction);
  verifyFrontendSet({ plan, manifest, deployAction, scope, workerFrontendsEnabled, marketingAvailable });
  plan.workerDeployments.forEach((worker) => verifyD1Worker(worker, manifest));
  plan.frontendWorkers.forEach((worker) => verifyFrontendWorker(worker, manifest));
  verifyOtherWrites(plan, deployAction, scope);
  return plannedNames;
}
