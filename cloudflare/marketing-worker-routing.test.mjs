import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './marketing-worker.mjs';

test('routes every marketing request through the Worker before static asset handling', () => {
  const source = readFileSync(new URL('./wrangler.marketing.jsonc', import.meta.url), 'utf8');
  const json = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const configuration = JSON.parse(json);
  assert.deepEqual(configuration.assets.run_worker_first, ['/*']);
});

test('canonicalizes www marketing paths before static asset slash handling', async () => {
  const env = {
    CANONICAL_HOST: 'gfcweather.com',
    WWW_HOST: 'www.gfcweather.com',
    APP_ORIGIN: 'https://app.gfcweather.com',
    PRODUCTION_WORKER_SHARED_SECRET: 'shared-secret',
    ASSETS: { fetch: () => new Response('site') },
  };
  const routes = ['/pricing?source=smoke', '/updates/?source=smoke'];
  await Promise.all(routes.map(async (path) => {
    const response = await worker.fetch(new Request(`https://www.gfcweather.com${path}`), env);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), `https://gfcweather.com${path}`);
  }));
});
