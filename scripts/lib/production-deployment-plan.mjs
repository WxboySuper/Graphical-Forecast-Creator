import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const sha256 = (filePath) => createHash('sha256').update(readFileSync(filePath)).digest('hex');

/** Lists the source migration files that Wrangler will check against the remote D1 migration history. */
function migrationFilesFor(worker) {
  if (!worker.migrateBeforeDeploy) return [];
  assert.ok(worker.migrationsDir, `${worker.name} must declare migrationsDir`);
  const directory = worker.migrationsDir;
  return readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sha256: sha256(join(directory, name)) }));
}

/** Builds and validates the D1 Worker deployments selected during Stage A. */
function plannedWorkerDeployments(selectedDeployments) {
  return selectedDeployments.map(({ worker, reason, changedPaths }) => {
    const planned = {
      name: worker.name,
      config: worker.config,
      d1Database: worker.d1Database,
      migrateBeforeDeploy: worker.migrateBeforeDeploy,
      migrationsDir: worker.migrationsDir ?? null,
      watchPaths: worker.watchPaths,
      reason,
      changedPaths,
      migrationFiles: migrationFilesFor(worker),
    };
    assert.ok(existsSync(planned.config), `${worker.name} config is missing from the selected source`);
    for (const migration of planned.migrationFiles) {
      assert.ok(existsSync(join(planned.migrationsDir, migration.name)), `${worker.name} migration ${migration.name} is missing from the selected source`);
    }
    return planned;
  });
}

/** Selects frontend Workers included in a live production plan. */
function plannedFrontendWorkers({ manifest, deployAction, workerFrontendsEnabled, marketingAvailable }) {
  if (deployAction !== 'live' || !workerFrontendsEnabled) return [];
  return manifest.workers
    .filter((worker) => worker.targets.includes('production') && worker.deployPath === 'deploy-main-to-vps')
    .filter((worker) => worker.name !== 'gfc-marketing' || marketingAvailable)
    .filter((worker) => existsSync(worker.config))
    .map((worker) => ({
      name: worker.name,
      config: worker.config,
      watchPaths: worker.watchPaths,
      reason: worker.name === 'gfc-production'
        ? 'live release rebuilds and deploys the application frontend'
        : 'live release builds the marketing asset bundle',
    }));
}

/** Builds the immutable, reviewable production plan from the Stage A selection. */
export function buildProductionDeploymentPlan({
  manifest,
  sourceRef,
  sourceSha,
  appVersion,
  releaseTag,
  deployAction,
  selectedDeployments,
  workerFrontendsEnabled,
  marketingAvailable,
  deployVpsFrontend,
  baselineState,
  scope = 'full',
}) {
  assert.ok(['live', 'stage', 'none'].includes(deployAction), `Unsupported production action: ${deployAction}`);
  assert.ok(['full', 'workers-only'].includes(scope), `Unsupported production plan scope: ${scope}`);
  assert.match(sourceSha, /^[0-9a-f]{40}$/, 'sourceSha must be a full commit SHA');
  const workers = plannedWorkerDeployments(deployAction === 'live' ? selectedDeployments : []);
  const frontendWorkers = scope === 'full'
    ? plannedFrontendWorkers({ manifest, deployAction, workerFrontendsEnabled, marketingAvailable })
    : [];
  const vpsAction = scope === 'full' ? deployAction : 'none';
  const plan = {
    schemaVersion: 1,
    target: 'production',
    scope,
    source: { ref: sourceRef, sha: sourceSha, version: appVersion, releaseTag },
    deployAction,
    workerNames: [...workers, ...frontendWorkers].map(({ name }) => name),
    workerDeployments: workers,
    frontendWorkers,
    vps: {
      deploy: vpsAction !== 'none',
      action: vpsAction,
      deployFrontend: scope === 'full' && deployAction === 'live' && deployVpsFrontend,
    },
    sentrySourceMaps: {
      production: scope === 'full' && deployAction !== 'none',
      stagingPreview: scope === 'full' && deployAction === 'stage',
    },
    workerBaselines: baselineState,
    d1MigrationNote: 'The listed source migrations are checked against remote D1 history after approval; Wrangler applies only migrations still pending there.',
  };
  return plan;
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
  assert.equal(plan.schemaVersion, 1, 'Unsupported production plan version');
  assert.equal(plan.target, 'production', 'Plan target must be production');
  assert.equal(plan.scope, scope, 'Plan scope differs from the expected deployment scope');
  assert.equal(plan.source.ref, sourceRef, 'Plan source ref differs from the validated source');
  assert.equal(plan.source.sha, sourceSha, 'Plan source SHA differs from the checked out source');
  assert.equal(plan.source.version, appVersion, 'Plan version differs from the validated source version');
  assert.equal(plan.source.releaseTag, releaseTag, 'Plan release tag differs from the validated release tag');
  assert.equal(plan.deployAction, deployAction, 'Plan action differs from the validated deploy action');
  assert.deepEqual(plan.workerBaselines, baselineState, 'Plan Worker baselines differ from the Stage A artifact');
  const plannedNames = plan.workerDeployments.map(({ name }) => name);
  assert.deepEqual(plan.workerNames, [...plan.workerDeployments, ...plan.frontendWorkers].map(({ name }) => name), 'Plan workerNames do not match the listed deployment set');
  assert.equal(new Set(plan.workerNames).size, plan.workerNames.length, 'Plan contains duplicate Workers');
  const expectedFrontends = scope === 'full'
    ? plannedFrontendWorkers({ manifest, deployAction, workerFrontendsEnabled, marketingAvailable })
    : [];
  assert.deepEqual(plan.frontendWorkers, expectedFrontends, 'Frontend Worker set differs from the Stage A selection');

  for (const planned of plan.workerDeployments) {
    const current = manifest.workers.find(({ name }) => name === planned.name);
    assert.ok(current, `Planned Worker ${planned.name} is missing from the deployment manifest`);
    for (const key of ['config', 'd1Database', 'migrateBeforeDeploy', 'migrationsDir']) {
      assert.equal(planned[key] ?? null, current[key] ?? null, `${planned.name} ${key} differs from the approved plan`);
    }
    assert.deepEqual(planned.watchPaths, current.watchPaths, `${planned.name} watchPaths differ from the approved plan`);
    assert.deepEqual(planned.migrationFiles, migrationFilesFor(current), `${planned.name} migration files differ from the approved plan`);
  }
  for (const planned of plan.frontendWorkers) {
    const current = manifest.workers.find(({ name }) => name === planned.name);
    assert.ok(current, `Planned frontend Worker ${planned.name} is missing from the deployment manifest`);
    assert.equal(current.deployPath, 'deploy-main-to-vps', `${planned.name} is not a frontend deployment`);
    assert.equal(planned.config, current.config, `${planned.name} config differs from the approved plan`);
    assert.deepEqual(planned.watchPaths, current.watchPaths, `${planned.name} watchPaths differ from the approved plan`);
    assert.ok(existsSync(planned.config), `${planned.name} config is missing from the selected source`);
  }
  if (scope === 'workers-only') {
    assert.deepEqual(plan.frontendWorkers, [], 'Workers-only plans cannot include frontend Workers');
  }
  if (plan.deployAction !== 'live') {
    assert.deepEqual(plan.workerNames, [], 'Non-live actions cannot include Worker deployments');
  }
  const vpsAction = scope === 'full' ? deployAction : 'none';
  assert.equal(plan.vps.deploy, vpsAction !== 'none', 'VPS plan does not match the deployment scope and action');
  assert.equal(plan.vps.action, vpsAction, 'VPS action differs from the deployment scope and action');
  assert.deepEqual(plan.sentrySourceMaps, {
    production: scope === 'full' && deployAction !== 'none',
    stagingPreview: scope === 'full' && deployAction === 'stage',
  }, 'Sentry source map writes differ from the deployment scope and action');
  return plannedNames;
}

/** Formats the Stage A plan for the workflow summary and approval screen context. */
export function formatProductionDeploymentPlan(plan) {
  const workerLines = plan.workerDeployments.length
    ? plan.workerDeployments.map((worker) => {
      const migrations = worker.migrationFiles.length
        ? `D1 ${worker.d1Database} migrations to check: ${worker.migrationFiles.map(({ name }) => `\`${name}\``).join(', ')}`
        : 'No D1 migration step';
      const watchPaths = worker.watchPaths.map((path) => `\`${path}\``).join(', ');
      const matchedPaths = worker.changedPaths.length ? ` Matched paths: ${worker.changedPaths.map((path) => `\`${path}\``).join(', ')}.` : '';
      return `- **${worker.name}** via \`${worker.config}\`. ${worker.reason}. Watched paths: ${watchPaths}.${matchedPaths} ${migrations}.`;
    })
    : ['- No feedback or telemetry Workers selected.'];
  const frontendLines = plan.frontendWorkers.length
    ? plan.frontendWorkers.map((worker) => `- **${worker.name}** via \`${worker.config}\`. ${worker.reason}. Watched paths: ${worker.watchPaths.map((path) => `\`${path}\``).join(', ')}.`)
    : ['- No production frontend Workers selected.'];
  return [
    `## Production deployment plan`,
    '',
    `- Target: production`,
    `- Action: \`${plan.deployAction}\``,
    `- Source: \`${plan.source.ref}\` at \`${plan.source.sha}\``,
    `- Version: \`${plan.source.version}\``,
    `- Release tag: \`${plan.source.releaseTag}\``,
    `- VPS: ${plan.vps.deploy ? `will run \`${plan.vps.action}\`` : 'skipped'}${plan.vps.deployFrontend ? ', including the optional VPS frontend copy' : ''}`,
    `- Sentry source map uploads: ${[plan.sentrySourceMaps.production && 'production', plan.sentrySourceMaps.stagingPreview && 'staging preview'].filter(Boolean).join(', ') || 'none'}`,
    '',
    '### Workers',
    ...workerLines,
    ...frontendLines,
    '',
    plan.d1MigrationNote,
  ].join('\n');
}
