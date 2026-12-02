import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { after, it } from 'node:test';
import { verifyLocalDebugIdAlignment } from './sentry-debug-id-alignment.mjs';

const fixtureRoot = resolve(import.meta.dirname, '../fixtures/sentry-worker');
const outputDir = mkdtempSync(join(tmpdir(), 'gfc-sentry-worker-build-'));
after(() => rmSync(outputDir, { recursive: true, force: true }));

it('stamps aligned Debug IDs on application and real Vite Worker output', async () => {
  await build({
    configFile: join(fixtureRoot, 'vite.config.mjs'),
    root: fixtureRoot,
    logLevel: 'silent',
    build: { outDir: outputDir, emptyOutDir: true },
  });

  const result = verifyLocalDebugIdAlignment(outputDir);
  assert.equal(result.ok, true, result.ok ? undefined : result.problems.join('\n'));
  assert.ok(result.checked >= 2, `Expected app and worker bundles with maps, checked ${result.checked}`);
});
