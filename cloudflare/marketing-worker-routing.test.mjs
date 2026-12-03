import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './marketing-worker.mjs';

test('routes every marketing request through the Worker before static asset handling', () => {
  const configuration = JSON.parse(readFileSync(new URL('./wrangler.marketing.jsonc', import.meta.url), 'utf8'));
  assert.ok(configuration.assets.run_worker_first.includes('/*'));
});

test('canonicalizes www marketing paths before static asset slash handling', async () => {
  const env = {
    CANONICAL_HOST: 'gfcweather.com',
    WWW_HOST: 'www.gfcweather.com',
    APP_ORIGIN: 'https://app.gfcweather.com',
    PRODUCTION_WORKER_SHARED_SECRET: 'shared-secret',
    ASSETS: { fetch: () => new Response('site') },
  };
  for (const path of ['/pricing?source=smoke', '/updates/?source=smoke']) {
    const response = await worker.fetch(new Request(`https://www.gfcweather.com${path}`), env);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), `https://gfcweather.com${path}`);
  }
});
