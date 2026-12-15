/** Every production mutation remains behind production-promote; safe preflight may run before that gate. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Normalised so the checks hold for CRLF checkouts as well as LF.
const workflow = (name) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

for (const name of ['deploy-workers.yml', 'bootstrap-stable-release.yml', 'prepare-stable-promotion.yml']) {
  test(`${name} is gated on production-promote`, () => {
    assert.match(workflow(name), /^\s+environment: production-promote\s*$/m);
  });
}

test('the production deploy gates the release-triggered path too, not only manual runs', () => {
  const deploy = workflow('deploy-main-to-vps.yml');
  assert.match(deploy, /release:\n\s+types:/);
  assert.match(deploy, /deploy_workers:[\s\S]*?uses: \.\/\.github\/workflows\/deploy-workers\.yml/);
  assert.match(deploy, /\n {2}deploy:\n[\s\S]*?needs: \[preflight, deploy_workers\]/);
});

test('live and staged production mutations share one approval gate', () => {
  const deploy = workflow('deploy-main-to-vps.yml');
  const workers = deploy.split('\n  deploy_workers:\n')[1].split('\n  deploy:\n')[0];
  const vps = deploy.split('\n  deploy:\n')[1];
  assert.match(workers, /needs\.preflight\.outputs\.deploy_action != 'none'/);
  assert.match(workers, /deploy_workers: \$\{\{ needs\.preflight\.outputs\.deploy_action == 'live'/);
  assert.match(workers, /uses: \.\/\.github\/workflows\/deploy-workers\.yml/);
  assert.match(workflow('deploy-workers.yml'), /environment: production-promote/);
  assert.match(vps, /needs\.deploy_workers\.result == 'success'/);
  assert.doesNotMatch(vps, /environment: production-promote/);
});

test('production source SHA is tied to its stable ref and saved worker history is fully paginated', () => {
  const shared = workflow('deploy-workers.yml');
  const productionJob = shared.split('\n  deploy_production:\n')[1];
  const pnpmSetup = productionJob.indexOf('- name: Setup pnpm');
  assert.ok(pnpmSetup >= 0 && pnpmSetup < productionJob.indexOf('- name: Setup Node.js'));
  assert.match(shared, /verify-sentry-sourcemaps\.mjs/);
  assert.match(shared, /if \[ -f scripts\/verify-sentry-sourcemaps\.mjs \]; then/);
  assert.match(shared, /Verify requested source commit belongs to the selected ref/);
  assert.match(shared, /git merge-base --is-ancestor "\$EXPECTED_SHA"/);
  assert.match(shared, /gh api --paginate --slurp[\s\S]*workflow_id/);
  assert.match(shared, /--paginate --slurp "repos\/\$\{REPOSITORY\}\/actions\/artifacts\?name=production-worker-deployment-state/);
  assert.match(shared, /SELECTED_REF=\$\(gh api --paginate "repos\/\$\{REPOSITORY\}\/tags\?per_page=100"/);
  assert.match(shared, /DEPLOY_WORKERS: \$\{\{ inputs\.deploy_workers \}\}/);
  assert.match(shared, /No completed Worker runs are available/);
  assert.match(workflow('deploy-main-to-vps.yml'), /case "\$ACTION" in\s+live\|stage\|none/);
  assert.match(shared, /production_backup_bucket/);
  assert.match(shared, /r2', 'object', 'put'/);
  assert.match(shared, /r2', 'object', 'get'/);
  assert.match(shared, /readFileSync\(backup\)\.equals\(readFileSync\(verified\)\)/);
  const workers = JSON.parse(readFileSync(new URL('../../cloudflare/workers.json', import.meta.url), 'utf8'));
  assert.ok(workers.productionD1BackupBucket, 'production D1 backups use a configured existing R2 bucket');
});

test('production preflight tests and builds before approval, then deploys the exact uploaded source artifacts', () => {
  const deploy = workflow('deploy-main-to-vps.yml');
  const preflight = deploy.split('\n  deploy_workers:\n')[0];
  const gated = deploy.slice(preflight.length);
  assert.match(preflight, /github\.event_name == 'workflow_dispatch'[\s\S]*?startsWith\(github\.event\.release\.target_commitish, 'stable\/'\)/);
  assert.match(preflight, /permissions:\s+contents: read\s+actions: write/);
  assert.match(preflight, /pnpm run test:all/);
  assert.match(preflight, /npm ci --prefix server/);
  assert.match(preflight, /Older stable rollback refs predate test:all/);
  assert.match(preflight, /npm test --prefix server/);
  assert.match(preflight, /pnpm run test:e2e/);
  assert.match(preflight, /pnpm run build/);
  assert.match(preflight, /pnpm run marketing:build/);
  assert.match(preflight, /Verify local Sentry debug ID alignment before approval/);
  assert.match(preflight, /production-banner-phase-live\.json/);
  assert.match(preflight, /production-banner-phase-live-pre\.json/);
  const liveBannerCopy = preflight.indexOf('cp build/alert-banner-live.json production-banner-phase-live.json');
  const liveBannerRestore = preflight.indexOf('mv build/alert-banner-live.json build/alert-banner.json');
  const prePromoteBannerCopy = preflight.indexOf('cp build/alert-banner-live-pre.json production-banner-phase-live-pre.json');
  assert.ok(liveBannerCopy >= 0, 'copy the live banner phase into the immutable artifact set');
  assert.ok(prePromoteBannerCopy >= 0, 'copy the live-pre banner phase into the immutable artifact set');
  assert.ok(
    liveBannerCopy < liveBannerRestore,
    'copy the live banner phase before restoring it to the build output',
  );
  assert.ok(
    prePromoteBannerCopy < liveBannerRestore,
    'copy the live-pre phase artifact before restoring the live banner',
  );
  assert.match(preflight, /actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(preflight, /Hash completed deploy artifacts/);
  assert.match(preflight, /VITE_SENTRY_SOURCEMAPS: 'true'/);
  assert.match(preflight, /SENTRY_AUTH_TOKEN: 'preflight-no-upload'/);
  assert.match(preflight, /SENTRY_ORG: 'preflight-no-upload'/);
  assert.match(preflight, /SENTRY_PROJECT: 'preflight-no-upload'/);
  assert.equal((preflight.match(/SENTRY_AUTH_TOKEN: 'preflight-no-upload'/g) ?? []).length, 2);
  assert.equal((preflight.match(/SENTRY_ORG: 'preflight-no-upload'/g) ?? []).length, 2);
  assert.equal((preflight.match(/SENTRY_PROJECT: 'preflight-no-upload'/g) ?? []).length, 2);
  assert.doesNotMatch(preflight, /\$\{\{\s*secrets\.(?:SENTRY_AUTH_TOKEN|SENTRY_ORG|SENTRY_PROJECT)/);
  assert.doesNotMatch(preflight, /PROD_SSH_KEY|CLOUDFLARE_API_TOKEN|STRIPE_SECRET_KEY/);
  assert.match(workflow('deploy-workers.yml'), /environment: production-promote/);
  assert.match(gated, /permissions:\s+contents: read\s+actions: read/);
  assert.match(gated, /needs: \[preflight, deploy_workers\]/);
  assert.match(gated, /ref: \$\{\{ needs\.preflight\.outputs\.source_sha \}\}/);
  assert.match(gated, /actions\/download-artifact@[0-9a-f]{40}/);
  assert.match(gated, /sha256sum --check production-artifacts\.sha256/);
  assert.match(gated, /Verify pinned source checkout/);
  const bannerCheck = gated.indexOf('Verify scheduled banner phase before production writes');
  const firstExternalWrite = gated.indexOf('Publish Sentry source maps (production)');
  assert.ok(bannerCheck >= 0 && bannerCheck < firstExternalWrite, 'banner phase check must precede production writes');
  assert.match(gated, /BANNER_SURFACE=live node scripts\/write-derived-alert-banner\.mjs/);
  assert.match(gated, /BANNER_SURFACE=live-pre-promote node scripts\/write-derived-alert-banner\.mjs/);
  assert.match(gated, /cmp -s/);
  assert.match(gated, /Restage the deployment/);
  assert.ok(bannerCheck < gated.indexOf('Setup SSH agent'), 'banner check must precede production credentials');
  assert.doesNotMatch(gated, /pnpm run build|pnpm run marketing:build/);
  assert.match(gated, /Setup SSH agent[\s\S]*?secrets\.PROD_SSH_KEY/);
  assert.match(gated, /Deploy production Worker frontend[\s\S]*?secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(gated, /MARKETING_AVAILABLE: \$\{\{ needs\.preflight\.outputs\.marketing_available \}\}[\s\S]*?\[ "\$MARKETING_AVAILABLE" = 'true' \]/);
  assert.doesNotMatch(gated, /'\$\{\{ needs\.preflight\.outputs\.marketing_available \}\}'/);
  assert.match(gated, /Smoke test production application Worker and API/);
  const vite = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  assert.match(vite, /uploadSourceMaps \|\| env\.VITE_SENTRY_SOURCEMAPS === 'true'/);
  assert.match(vite, /emitSourceMaps\s*\?\s*\[/);
  assert.match(vite, /authToken: uploadSourceMaps \? env\.SENTRY_AUTH_TOKEN : undefined/);
  assert.match(vite, /sourcemap: emitSourceMaps \? 'hidden' : false/);
  assert.match(vite, /sourcemaps:\s*\{[^}]*upload:\s*false/s);
});

test('release-stable refuses a package.json on another major than the stable branch', () => {
  const release = workflow('release-stable.yml');
  assert.match(release, /LINE_MAJOR="\$\{BASH_REMATCH\[1\]\}"/);
  assert.match(release, /is not on the \$\{RELEASE_REF\} major/);
});
