import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker, { TSTM_STATUS_SYNC_CRON } from './tstm-worker.mjs';

const ORIGIN = 'https://app.gfcweather.com';
const env = { CORS_ALLOWED_ORIGINS: `${ORIGIN},http://localhost:3002` };
const NOW = Date.parse('2026-06-15T15:00:00Z');

const stored = (overrides = {}) => ({
  run: '2026-06-15T12:00:00Z',
  day: 1,
  period: 'full',
  features: [{ type: 'Feature', properties: {}, geometry: null }],
  effectiveStart: '2026-06-15T12:00:00Z',
  effectiveEnd: '2026-06-16T12:00:00Z',
  forecastHours: [0],
  warnings: [],
  thresholds: {},
  sources: {},
  generatedAt: '2026-06-15T14:30:00Z',
  ingestedAt: '2026-06-15T14:40:00.000Z',
  complete: true,
  domain: 'conus',
  ...overrides,
});

/** A fake R2 binding. `objects` maps a key to its stored body string. Counts every get. */
const bucketWith = (objects = {}, { size } = {}) => {
  const reads = [];
  return {
    reads,
    get: (key) => {
      reads.push(key);
      if (!(key in objects)) return null;
      const body = typeof objects[key] === 'string' ? objects[key] : JSON.stringify(objects[key]);
      return { size: size ?? Buffer.byteLength(body), text: () => body };
    },
  };
};

const get = (path, init = {}) => new Request(`https://tstm.example.invalid${path}`, init);

const serve = (path, bucket, options = {}) => worker.fetch(get(path, options.init), { TSTM_BUCKET: bucket, ...env }, options.ctx ?? {});

const withFrozenClock = async (fn) => {
  const original = Date.now;
  Date.now = () => NOW;
  try {
    return await fn();
  } finally {
    Date.now = original;
  }
};

test('serves the stored day with the same body the app already reads', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  const response = await withFrozenClock(() => serve('/api/tstm/latest?day=1&period=full', bucket));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), stored());
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=300');
  assert.deepEqual(bucket.reads, ['tstm/v1/day1/full.json']);
});

test('serves a stored thunder-free day as an empty outlook, not a miss or corrupt object', async () => {
  const empty = stored({ day: 2, features: [] });
  const bucket = bucketWith({ 'tstm/v1/day2/full.json': empty });
  const response = await withFrozenClock(() => serve('/api/tstm/latest?day=2&period=full', bucket));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), empty);

  const status = await withFrozenClock(() => serve('/api/tstm/status', bucket));
  const body = await status.json();
  assert.equal(body.cache.day2.full.available, true);
  assert.equal(body.cache.day2.full.run, '2026-06-15T12:00:00Z');
});

test('default period is full, and the day must be 1 or 2', async () => {
  const bucket = bucketWith({ 'tstm/v1/day2/full.json': stored({ day: 2 }) });
  const ok = await withFrozenClock(() => serve('/api/tstm/latest?day=2', bucket));
  assert.equal(ok.status, 200);
  for (const path of ['/api/tstm/latest', '/api/tstm/latest?day=3', '/api/tstm/latest?day=abc']) {
    const response = await serve(path, bucket);
    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).error, 'day must be 1 or 2.');
  }
});

test('an unknown period is a 400, and 4hr or 1hr are cache misses because only full is stored', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  const bad = await serve('/api/tstm/latest?day=1&period=2hr', bucket);
  assert.equal(bad.status, 400);
  for (const period of ['4hr', '1hr']) {
    const response = await serve(`/api/tstm/latest?day=1&period=${period}`, bucket);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).reason, 'cache_miss');
  }
  assert.deepEqual(bucket.reads, []);
});

test('a missing object is a cache miss, cached briefly so polling does not re-read R2', async () => {
  const response = await serve('/api/tstm/latest?day=1', bucketWith({}));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'No cached TSTM data available.', reason: 'cache_miss' });
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
});

test('unparseable, mismatched, or oversize objects are corrupt, never served', async () => {
  for (const body of ['{not json', JSON.stringify(stored({ day: 2 })), JSON.stringify(stored({ features: 'x' }))]) {
    const response = await serve('/api/tstm/latest?day=1', bucketWith({ 'tstm/v1/day1/full.json': body }));
    assert.equal(response.status, 404);
    assert.equal((await response.json()).reason, 'cache_corrupt');
  }
  const oversize = await serve('/api/tstm/latest?day=1', bucketWith({ 'tstm/v1/day1/full.json': JSON.stringify(stored()) }, { size: 5 * 1024 * 1024 }));
  assert.equal((await oversize.json()).reason, 'cache_corrupt');
});

test('an incomplete or malformed feature payload is corrupt', async () => {
  const invalid = stored({ complete: false, features: [{ type: 'Feature', properties: null }] });
  const response = await worker.fetch(new Request(`${ORIGIN}/api/tstm/latest?day=1`), {
    ...env,
    TSTM_BUCKET: bucketWith({ 'tstm/v1/day1/full.json': invalid }),
  });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).reason, 'cache_corrupt');
});

test('a complete thunder-free payload with no features is valid', async () => {
  const now = Date.now();
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored({
    run: new Date(now).toISOString(),
    effectiveEnd: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
    ingestedAt: new Date(now).toISOString(),
    features: [],
  }) });
  const response = await worker.fetch(new Request(`${ORIGIN}/api/tstm/latest?day=1`), { ...env, TSTM_BUCKET: bucket });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).features, []);
});

test('an object past its window plus the grace period is stale', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored({ effectiveEnd: '2026-06-15T08:00:00Z' }) });
  const response = await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).reason, 'cache_stale');
});

test('status reports each day with full as the only available period', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  const response = await withFrozenClock(() => serve('/api/tstm/status', bucket));
  const body = await response.json();
  assert.equal(body.cache.day1.full.available, true);
  assert.equal(body.cache.day1.full.run, '2026-06-15T12:00:00Z');
  assert.deepEqual(body.cache.day1['4hr'], { available: false, reason: 'cache_miss' });
  assert.equal(body.cache.day2.full.reason, 'cache_miss');
});

test('health returns 200 for late-only day 2 and 503 for real availability failures', async () => {
  const objects = {
    'tstm/v1/day1/full.json': stored(),
    'tstm/v1/day2/full.json': stored({ day: 2 }),
  };
  const healthy = await withFrozenClock(() => serve('/api/tstm/health', bucketWith(objects)));
  assert.equal(healthy.status, 200);
  assert.deepEqual(await healthy.json(), { ok: true });
  assert.equal(healthy.headers.get('Cache-Control'), 'public, max-age=60');

  const normalDailyCadence = await withFrozenClock(() => serve('/api/tstm/health', bucketWith({
    'tstm/v1/day1/full.json': stored(),
    'tstm/v1/day2/full.json': stored({ day: 2, ingestedAt: '2026-06-14T15:00:00Z' }),
  })));
  assert.equal(normalDailyCadence.status, 200);

  const stale = await withFrozenClock(() => serve('/api/tstm/health', bucketWith({
    ...objects,
    'tstm/v1/day2/full.json': stored({ day: 2, ingestedAt: '2026-06-14T12:59:59Z' }),
  })));
  assert.equal(stale.status, 200);
  assert.deepEqual(await stale.json(), { ok: true, stale: true, late: ['tstm.day2.ingestion_stale'] });

  const missingDay = await withFrozenClock(() => serve('/api/tstm/health', bucketWith({ 'tstm/v1/day1/full.json': stored() })));
  assert.equal(missingDay.status, 503);
});

test('without the storage binding the Worker answers 503 and never caches it', async () => {
  const response = await worker.fetch(get('/api/tstm/latest?day=1'), env, {});
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('only the two routes and GET/HEAD/OPTIONS are served', async () => {
  const bucket = bucketWith({});
  assert.equal((await serve('/nope', bucket)).status, 404);
  const post = await worker.fetch(get('/api/tstm/latest?day=1', { method: 'POST' }), { TSTM_BUCKET: bucket, ...env }, {});
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET, HEAD, OPTIONS');
});

test('HEAD returns headers without a body', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  const response = await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket, { init: { method: 'HEAD' } }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '');
});

test('CORS allows only configured origins, and per request rather than from the cache', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  const allowed = await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket, { init: { headers: { Origin: ORIGIN } } }));
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const denied = await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket, { init: { headers: { Origin: 'https://evil.example' } } }));
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);

  const preflight = await worker.fetch(get('/api/tstm/latest', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env, {});
  assert.equal(preflight.status, 204);
  const blocked = await worker.fetch(get('/api/tstm/latest', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env, {});
  assert.equal(blocked.status, 403);
});

test('the edge cache serves repeat reads without touching R2, and never stores an error', async () => {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: (request) => store.get(request.url)?.clone(),
      put: (request, response) => Promise.resolve(store.set(request.url, response)),
    },
  };
  try {
    const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
    const first = await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket));
    assert.equal(first.status, 200);
    const second = await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket, { init: { headers: { Origin: ORIGIN } } }));
    assert.deepEqual(await second.json(), stored());
    assert.equal(bucket.reads.length, 1, 'the second read is served from the edge cache');
    assert.equal(second.headers.get('Access-Control-Allow-Origin'), ORIGIN);

    const failing = bucketWith({});
    await serve('/api/tstm/latest?day=2', failing);
    assert.equal(store.get('https://tstm.example.invalid/api/tstm/latest?day=2&period=full')?.status, 404, 'a miss is cached for its short TTL, under the normalized key');
    assert.equal(store.size, 2, 'the 200 and the miss are each cached once');
  } finally {
    delete globalThis.caches;
  }
});

/** A bucket whose reads fail, as during an R2 outage or a binding error. */
const failingBucket = () => ({
  get: () => {
    throw new Error('R2 unavailable');
  },
});

test('an R2 read failure answers 503 unavailable and is never cached, instead of an unhandled error', async () => {
  const response = await serve('/api/tstm/latest?day=1', failingBucket());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, 'unavailable');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('status reports an R2 read failure as unavailable for that period, still answering 200', async () => {
  const response = await serve('/api/tstm/status', failingBucket());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.cache.day1.full, { available: false, reason: 'unavailable' });
});

test('unknown paths under the Worker are 404, not routed to status by default', async () => {
  const bucket = bucketWith({});
  assert.equal((await serve('/api/tstm/latests', bucket)).status, 404);
  assert.equal((await serve('/api/tstm/latest/extra', bucket)).status, 404);
  assert.deepEqual(bucket.reads, []);
});

test('query parameters the handlers ignore do not split the edge cache', async () => {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: (request) => store.get(request.url)?.clone(),
      put: (request, response) => Promise.resolve(store.set(request.url, response)),
    },
  };
  try {
    const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
    await withFrozenClock(() => serve('/api/tstm/latest?day=1', bucket));
    const other = await withFrozenClock(() => serve('/api/tstm/latest?day=1&period=full&noise=42', bucket));
    assert.equal(other.status, 200);
    assert.equal(bucket.reads.length, 1, 'the second request shares the first entry');

    await withFrozenClock(() => serve('/api/tstm/status?x=1', bucket));
    await withFrozenClock(() => serve('/api/tstm/status?x=2', bucket));
    assert.equal(store.size, 2, 'one latest entry and one status entry');
  } finally {
    delete globalThis.caches;
  }
});

const tstmSyncEnv = (bucket) => ({
  TSTM_BUCKET: bucket,
  BETTERSTACK_API_TOKEN: 'token-test',
  BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
  BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
  BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
  BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
});

test('scheduled handler ignores a mismatched cron without reading R2', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  await worker.scheduled({ cron: '0 4 * * *' }, { TSTM_BUCKET: bucket });
  assert.deepEqual(bucket.reads, []);
});

test('scheduled handler returns without reading R2 when TSTM_BUCKET is missing', async () => {
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => { errors.push(args.join(' ')); };
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, {});
  } finally { console.error = originalError; }
  assert.ok(errors.some((line) => line.includes('TSTM_BUCKET missing')));
});

test('scheduled handler runs the Better Stack status sync on the TSTM cron', async () => {
  const bucket = {
    ...bucketWith({
      'tstm/v1/day1/full.json': stored(),
      'tstm/v1/day2/full.json': stored({ day: 2 }),
    }),
    put: async () => {},
  };
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  try {
    await withFrozenClock(() => worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, tstmSyncEnv(bucket)));
  } finally { globalThis.fetch = originalFetch; }
  assert.ok(calls.some(({ url }) => url.startsWith('https://incidents.betterstack.com/api/v8/incidents')));
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token-test');
});

test('scheduled handler ignores a missing cron without reading R2', async () => {
  const bucket = {
    ...bucketWith({
      'tstm/v1/day1/full.json': stored(),
      'tstm/v1/day2/full.json': stored({ day: 2 }),
    }),
    put: async () => {},
  };
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches += 1;
    return Response.json({ data: [] });
  };
  try {
    await worker.scheduled({}, tstmSyncEnv(bucket));
  } finally { globalThis.fetch = originalFetch; }
  assert.deepEqual(bucket.reads, []);
  assert.equal(fetches, 0);
});

test('scheduled handler skips before reading R2 when Better Stack config is missing', async () => {
  const bucket = {
    ...bucketWith({ 'tstm/v1/day1/full.json': stored() }),
    put: async () => {},
  };
  const logs = [];
  const originalInfo = console.info;
  console.info = (...args) => { logs.push(args.join(' ')); };
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, { TSTM_BUCKET: bucket });
  } finally { console.info = originalInfo; }
  assert.deepEqual(bucket.reads, []);
  assert.ok(logs.some((line) => line.includes('Better Stack config missing')));
});

test('scheduled handler logs and propagates Better Stack sync failures', async () => {
  const bucket = {
    ...bucketWith({
      'tstm/v1/day1/full.json': stored(),
      'tstm/v1/day2/full.json': stored({ day: 2 }),
      'tstm/v1/ops/betterstack-state.json': { monitorOutageReportId: 'down-open' },
    }),
    put: async () => {},
  };
  const errors = [];
  const originalError = console.error;
  const originalFetch = globalThis.fetch;
  console.error = (...args) => { errors.push(args.join(' ')); };
  globalThis.fetch = async (input) => {
    if (String(input).startsWith('https://incidents.betterstack.com/api/v8/incidents')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    throw new Error('update failed with Bearer token-test');
  };
  try {
    await assert.rejects(
      () => withFrozenClock(() => worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, tstmSyncEnv(bucket))),
      (error) => {
        // Two steps fail here (the outage close and the healthy-tick orphan lookup), so they arrive aggregated.
        assert.ok(error instanceof AggregateError, 'two failing steps must arrive as an AggregateError');
        assert.equal(error.errors.length, 2);
        return error.errors.every((item) => /update failed/i.test(item.message));
      },
    );
  } finally {
    console.error = originalError;
    globalThis.fetch = originalFetch;
  }
  assert.ok(errors.some((line) => line.includes('[tstm-worker] status sync error')));
  for (const line of errors) {
    assert.ok(!line.includes('token-test'), `console logs must not include the API token: ${line}`);
  }
});

test('the byte cap matches the publisher, so the Worker never refuses an object the publisher can write', () => {
  const js = readFileSync(new URL('./tstm-worker.mjs', import.meta.url), 'utf8');
  const py = readFileSync(new URL('../scripts/tstm/publish.py', import.meta.url), 'utf8');
  // Both declare the cap as a product of integers, such as `1024 * 1024`.
  const capOf = (source, pattern) => {
    const match = source.match(pattern);
    assert.ok(match, 'the file declares the cap');
    return match[1].split('*').map((factor) => Number(factor.trim())).reduce((a, b) => a * b, 1);
  };
  assert.equal(
    capOf(js, /const MAX_OBJECT_BYTES = ([\d\s*]+);/),
    capOf(py, /^MAX_OBJECT_BYTES = ([\d\s*]+)$/m),
  );
});
