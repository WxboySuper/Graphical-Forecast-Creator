/**
 * Publishes Sentry source maps from the final build output directory. Upload runs
 * after post-build steps so the artifacts Workers deploy match the uploaded maps.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSentryBuildPluginManager } from '@sentry/bundler-plugins/core';
import {
  buildReleaseName,
  evaluateSentryConfig,
} from './lib/sentry-sourcemap-verification.mjs';
import { verifyLocalDebugIdAlignment } from './lib/sentry-debug-id-alignment.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const BUILD_DIR = resolve(ROOT, process.argv[2] || 'build');

const fail = (message) => {
  console.error(`::error::${message}`);
  process.exit(1);
};

const main = async () => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  const release = buildReleaseName(pkg);
  const { configured, missing } = evaluateSentryConfig(process.env);

  if (!configured) {
    console.log(
      `Sentry publication not configured (missing ${missing.join(', ')}); skipping upload.`
    );
    process.exit(0);
  }

  if (!existsSync(BUILD_DIR)) {
    fail(`Build output directory not found: ${BUILD_DIR}`);
  }

  const alignment = verifyLocalDebugIdAlignment(BUILD_DIR);
  if (!alignment.ok) {
    fail(
      `Build artifacts are not ready for Sentry upload:\n${alignment.problems.join('\n')}`
    );
  }
  console.log(`Verified debug ID alignment for ${alignment.checked} bundle(s) in ${BUILD_DIR}.`);

  const manager = createSentryBuildPluginManager(
    {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      release: { name: release },
      sourcemaps: {
        assets: ['**/*.js', '**/*.map'],
      },
      telemetry: false,
    },
    { silent: false }
  );

  try {
    await manager.createRelease();
    const upload = await manager.uploadSourcemaps([BUILD_DIR], { prepareArtifacts: false });
    if (!upload.uploaded) {
      fail(`Sentry source map upload did not publish any artifacts for release ${release}.`);
    }
    console.log(`Published Sentry source maps for release ${release} from ${BUILD_DIR}.`);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
};

main();