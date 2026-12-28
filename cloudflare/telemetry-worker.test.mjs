import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import worker, { ALLOWED_EVENTS, fetchTelemetry, validateEvent } from './telemetry-worker.mjs';
import { CLIENT_PLATFORMS, readClientPlatform } from './telemetry/events.mjs';
import { withPing } from './discord-ping.mjs';
import { countKind, pingChannel } from './telemetry/channel.mjs';
import { resetKeyCache } from './feedback/auth.mjs';
import { clerkEnv, clerkSessionToken, clerkSigningKey } from './clerk-session-test-helpers.mjs';
import { buildEventsDigestQuery, DEFAULT_DASHBOARD_URL, DIGEST_CRON, PURGE_CRON, sendDailyDigest } from './telemetry/digest.mjs';
import { dailyHash, purgeOldDedupe, recordUnique } from './telemetry/daily-counts.mjs';
import { buildEventsQuery, buildLocationsQuery, buildPagesQuery, parseDays, parseEventFilters, readAdminData } from './telemetry/admin.mjs';

function insertDedupe(db, args) {
  const [kind, day, hash] = args;
  const key = `${kind}|${day}|${hash}`;
  if (db.dedupe.has(key)) return { meta: { changes: 0 } };
  db.dedupe.add(key);
  // Model the migration trigger as an atomic side effect of this single insert.
  const countKey = `${kind}|${day}`;
  db.counts.set(countKey, (db.counts.get(countKey) ?? 0) + 1);
  return { meta: { changes: 1 } };
}

function deleteOldDedupe(db, currentDay) {
  const before = db.dedupe.size;
  for (const key of db.dedupe) {
    if (key.split('|')[1] < currentDay) db.dedupe.delete(key);
  }
  return { meta: { changes: before - db.dedupe.size } };
}

async function captureErrors(callback) {
  const errors = [];
  const originalError = console.error;
  console.error = (...values) => errors.push(values);
  try { await callback(); }
  finally { console.error = originalError; }
  return errors;
}

class FakeD1 {
  dedupe = new Set();
  counts = new Map();
  executions = [];
  prepare(sql) {
    const statement = {
      args: [],
      bind(...values) { statement.args = values; return statement; },
      run: () => sql === 'DELETE FROM telemetry_dedupe WHERE 0' ? { meta: { changes: 0 } } : this.run(sql, statement.args),
      first: () => ({ ok: 1 }),
      all: () => ({ results: [...this.counts].map(([key, count]) => { const [kind, day] = key.split('|'); return { kind, day, count }; }).filter((row) => row.day >= statement.args[0]) }),
    };
    return statement;
  }
  async run(sql, args) {
    this.executions.push({ sql, args });
    if (sql.startsWith('INSERT OR IGNORE INTO telemetry_dedupe')) return insertDedupe(this, args);
    if (sql.startsWith('DELETE')) return deleteOldDedupe(this, args[0]);
    return { meta: { changes: 0 } };
  }
}

const NOW = Date.UTC(2026, 10, 17, 12);
const accessDomain = 'gfc-test.cloudflareaccess.com';
const accessAud = 'telemetry-test-audience';
const signing = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const accessJwk = await crypto.subtle.exportKey('jwk', signing.publicKey);
accessJwk.kid = 'telemetry-test-key';
const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
async function makeAccessToken() {
  const header = base64url({ alg: 'RS256', kid: accessJwk.kid });
  const payload = base64url({ iss: `https://${accessDomain}`, aud: [accessAud], exp: Math.floor(NOW / 1000) + 3600, iat: Math.floor(NOW / 1000), sub: 'admin-test' });
  const message = `${header}.${payload}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signing.privateKey, new TextEncoder().encode(message));
  return `${message}.${Buffer.from(signature).toString('base64url')}`;
}
const baseEnv = () => {
  const rateCounts = new Map();
  return {
    TELEMETRY_HASH_SECRET: 'test-secret',
    TELEMETRY_DB: new FakeD1(),
    TELEMETRY_EVENTS: { points: [], writeDataPoint(point) { this.points.push(point); } },
    TELEMETRY_RATE_LIMITER: { async limit({ key }) { const count = rateCounts.get(key) ?? 0; rateCounts.set(key, count + 1); return { success: count < 60 }; } },
    TELEMETRY_ALLOWED_ORIGINS: 'https://app.gfcweather.com',
    NOW: () => NOW,
  };
};
const post = (path, { env = baseEnv(), body = {}, headers = {}, cf = { country: 'US' } } = {}) => {
  const request = new Request(`https://telemetry.gfcweather.com${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1', 'user-agent': 'test-agent', ...headers }, body: JSON.stringify(body) });
  Object.defineProperty(request, 'cf', { value: cf });
  return fetchTelemetry(request, env);
};

test('daily hash salts rotate by UTC date and separate namespaces', async () => {
  const a = await dailyHash('secret', '2026-11-17', 'visit', 'input');
  assert.notEqual(a, await dailyHash('secret', '2026-11-18', 'visit', 'input'));
  assert.notEqual(a, await dailyHash('secret', '2026-11-17', 'active', 'input'));
  assert.equal(a, await dailyHash('secret', '2026-11-17', 'visit', 'input'));
});

test('health checks telemetry D1 and returns a short cacheable status', async () => {
  const healthy = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/health'), baseEnv());
  assert.equal(healthy.status, 200);
  assert.deepEqual(await healthy.json(), { ok: true });
  assert.equal(healthy.headers.get('cache-control'), 'public, max-age=60');

  const unavailable = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/health'), { ...baseEnv(), TELEMETRY_DB: undefined });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { ok: false, failing: ['telemetry.d1'] });
});

test('telemetry health serves bodyless HEAD from the canonical cached GET path', async () => {
  const originalCaches = globalThis.caches;
  const store = new Map();
  let nextCacheHit = null;
  let cachedHeadBodyCancelled = false;
  globalThis.caches = {
    default: {
      match(key) {
        if (nextCacheHit) {
          const hit = nextCacheHit;
          nextCacheHit = null;
          return Promise.resolve(hit);
        }
        return Promise.resolve(store.get(key.url)?.clone() ?? null);
      },
      put(key, response) { store.set(key.url, response); return Promise.resolve(); },
    },
  };
  const env = baseEnv();
  let probes = 0;
  const prepare = env.TELEMETRY_DB.prepare.bind(env.TELEMETRY_DB);
  env.TELEMETRY_DB.prepare = (...args) => { probes += 1; return prepare(...args); };
  try {
    const get = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/health/'), env);
    assert.equal(get.status, 200);
    assert.deepEqual(await get.json(), { ok: true });
    nextCacheHit = new Response(new ReadableStream({ cancel() { cachedHeadBodyCancelled = true; } }), {
      status: 200,
      headers: { 'cache-control': 'public, max-age=60' },
    });
    const head = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/health', { method: 'HEAD' }), env);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('cache-control'), 'public, max-age=60');
    assert.equal(await head.text(), '');
    assert.equal(cachedHeadBodyCancelled, true);
    const afterHead = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/health/'), env);
    assert.deepEqual(await afterHead.json(), { ok: true });
    assert.equal(probes, 2, 'only the GET runs the read and write probe');
    const unsupported = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/health', { method: 'POST' }), env);
    assert.equal(unsupported.status, 405);
    assert.equal(unsupported.headers.get('allow'), 'GET, HEAD');
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('dedupe increments a daily count once and purge removes prior-day hashes', async () => {
  const db = new FakeD1();
  assert.equal(await recordUnique(db, 'visit', '2026-11-16', 'hash-a'), true);
  assert.equal(await recordUnique(db, 'visit', '2026-11-16', 'hash-a'), false);
  assert.equal(await recordUnique(db, 'visit', '2026-11-17', 'hash-b'), true);
  assert.equal(db.counts.get('visit|2026-11-16'), 1);
  assert.equal(db.executions.length, 3);
  assert.ok(db.executions.every(({ sql }) => sql.startsWith('INSERT OR IGNORE INTO telemetry_dedupe')));
  const migration = await readFile(new URL('./telemetry/migrations/0001_telemetry.sql', import.meta.url), 'utf8');
  assert.match(migration, /CREATE TRIGGER telemetry_dedupe_counts_after_insert\s+AFTER INSERT ON telemetry_dedupe/i);
  assert.match(migration, /ON CONFLICT\(kind, day\) DO UPDATE SET count = count \+ 1/i);
  await purgeOldDedupe(db, '2026-11-17');
  assert.deepEqual([...db.dedupe], ['visit|2026-11-17|hash-b']);
});

test('visit accepts no cookies and returns no content on success', async () => {
  const env = baseEnv();
  const cookie = await post('/v1/visit', { env, headers: { cookie: 'session=secret' } });
  assert.equal(cookie.status, 400);
  const first = await post('/v1/visit', { env });
  const second = await post('/v1/visit', { env });
  assert.equal(first.status, 204);
  assert.equal(second.status, 204);
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 1);
});

test('visit and active accept the body-less pings the app and marketing site actually send', async () => {
  // Mirrors fetch(url, { method: 'POST' }) from the browser: no Content-Type, no body.
  const bare = (path, env, headers = {}) => fetchTelemetry(new Request(`https://telemetry.gfcweather.com${path}`, { method: 'POST', headers: { origin: 'https://app.gfcweather.com', 'cf-connecting-ip': '192.0.2.9', 'user-agent': 'test-agent', ...headers } }), env);
  const env = baseEnv();
  const visit = await bare('/v1/visit', env);
  assert.equal(visit.status, 204);
  assert.equal(visit.headers.get('access-control-allow-origin'), 'https://app.gfcweather.com');
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 1);
  const activeEnv = Object.assign(baseEnv(), { FIREBASE_PROJECT_ID: 'gfc-test' });
  assert.equal((await bare('/v1/active', activeEnv)).status, 401);
  const wrongType = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/v1/visit', { method: 'POST', headers: { origin: 'https://app.gfcweather.com', 'content-type': 'text/plain' }, body: '{}' }), baseEnv());
  assert.equal(wrongType.status, 400);
  const eventNoType = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/v1/event', { method: 'POST', headers: { origin: 'https://app.gfcweather.com' }, body: '{"event":"page_view","version":"2.0.0"}' }), baseEnv());
  assert.equal(eventNoType.status, 400);
});

// Throwaway Firebase-style signing key, generated per run. The JWKS endpoint is replaced by env.JWKS_FETCH.
const firebaseProject = 'gfc-test';
const firebaseKid = 'firebase-test-key';
const firebaseSigning = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const firebaseJwk = { ...(await crypto.subtle.exportKey('jwk', firebaseSigning.publicKey)), kid: firebaseKid };
async function firebaseIdToken(sub) {
  const header = base64url({ alg: 'RS256', kid: firebaseKid });
  const seconds = Math.floor(NOW / 1000);
  const payload = base64url({ iss: `https://securetoken.google.com/${firebaseProject}`, aud: firebaseProject, exp: seconds + 3600, iat: seconds, auth_time: seconds, sub });
  const message = `${header}.${payload}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', firebaseSigning.privateKey, new TextEncoder().encode(message));
  return `${message}.${Buffer.from(signature).toString('base64url')}`;
}
const activeEnv = (allowedOrigins) => {
  resetKeyCache();
  return Object.assign(baseEnv(), {
    FIREBASE_PROJECT_ID: firebaseProject,
    TELEMETRY_ALLOWED_ORIGINS: allowedOrigins,
    JWKS_FETCH: async () => Response.json({ keys: [firebaseJwk] }, { headers: { 'cache-control': 'max-age=3600' } }),
  });
};

test('successful active pings count live users, beta users apart, and localhost not at all', async () => {
  const env = activeEnv('https://beta.gfcweather.com,https://app.gfcweather.com,http://localhost:5173');
  const ping = (origin, sub) => firebaseIdToken(sub).then((token) => post('/v1/active', { env, headers: { origin, authorization: `Bearer ${token}` } }));
  const liveCount = () => env.TELEMETRY_DB.counts.get('active|2026-11-17');
  const betaCount = () => env.TELEMETRY_DB.counts.get('beta_active|2026-11-17');

  const live = await ping('https://app.gfcweather.com', 'user-a');
  assert.equal(live.status, 204);
  assert.equal(live.headers.get('access-control-allow-origin'), 'https://app.gfcweather.com');
  assert.equal(liveCount(), 1);
  assert.equal(betaCount(), undefined);

  assert.equal((await ping('https://app.gfcweather.com', 'user-a')).status, 204);
  assert.equal(liveCount(), 1, 'the same live user counts once a day');

  assert.equal((await ping('https://beta.gfcweather.com', 'user-a')).status, 204);
  assert.equal(betaCount(), 1, 'the same user on beta is a beta active user');
  assert.equal(liveCount(), 1, 'beta activity does not move the live count');

  const local = await ping('http://localhost:5173', 'user-b');
  assert.equal(local.status, 204, 'localhost gets the same success response');
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(liveCount(), 1, 'localhost is not counted as live');
  assert.equal(betaCount(), 1, 'localhost is not counted as beta');

  assert.equal((await ping('https://app.gfcweather.com', 'user-b')).status, 204);
  assert.equal(liveCount(), 2, 'a second live user is counted once');
  assert.equal(betaCount(), 1);
});

test('a ping channel follows its origin: beta, live, no origin counted as live, and local development', () => {
  const channel = (origin) => pingChannel(new Request('https://telemetry.gfcweather.com/v1/visit', { method: 'POST', headers: origin ? { origin } : {} }));
  assert.equal(channel('https://beta.gfcweather.com'), 'beta');
  assert.equal(channel('https://app.gfcweather.com'), 'live');
  assert.equal(channel('https://gfcweather.com'), 'live');
  assert.equal(channel('https://gfc.weatherboysuper.com'), 'live');
  assert.equal(channel(null), 'live', 'a ping without an Origin header is counted today, so it stays live');
  assert.equal(channel('http://localhost:5173'), null);
  assert.equal(channel('http://127.0.0.1:3000'), null);
  assert.equal(countKind('beta', 'visit'), 'beta_visit');
  assert.equal(countKind('live', 'active'), 'active', 'live keeps the original kind so existing hashes still match');
});

test('visits are counted under the channel of their origin, and localhost is accepted but not counted', async () => {
  const env = Object.assign(baseEnv(), { TELEMETRY_ALLOWED_ORIGINS: 'https://beta.gfcweather.com,https://app.gfcweather.com,https://gfcweather.com,http://localhost:5173' });
  const visit = (origin, ip = '192.0.2.40', headers = {}) => fetchTelemetry(new Request('https://telemetry.gfcweather.com/v1/visit', { method: 'POST', headers: { ...(origin ? { origin } : {}), 'cf-connecting-ip': ip, 'user-agent': 'test-agent', ...headers } }), env);

  const beta = await visit('https://beta.gfcweather.com');
  assert.equal(beta.status, 204);
  assert.equal(beta.headers.get('access-control-allow-origin'), 'https://beta.gfcweather.com');
  assert.equal(env.TELEMETRY_DB.counts.get('beta_visit|2026-11-17'), 1);
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), undefined);

  await visit('https://beta.gfcweather.com');
  assert.equal(env.TELEMETRY_DB.counts.get('beta_visit|2026-11-17'), 1, 'the same beta visitor counts once a day');

  await visit('https://app.gfcweather.com');
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 1, 'the same visitor on live is a separate count');
  assert.equal(env.TELEMETRY_DB.counts.get('beta_visit|2026-11-17'), 1);

  await visit('https://gfcweather.com', '192.0.2.41');
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 2);

  const local = await visit('http://localhost:5173', '192.0.2.42');
  assert.equal(local.status, 204, 'localhost gets the same success response as before');
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 2, 'localhost is not counted');
  assert.equal(env.TELEMETRY_DB.counts.get('beta_visit|2026-11-17'), 1);

  const noOrigin = await visit(null, '192.0.2.43');
  assert.equal(noOrigin.status, 204);
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 3, 'a ping without an Origin is still counted as live');

  const unlisted = await visit('https://evil.example', '192.0.2.44');
  assert.equal(unlisted.status, 403, 'unlisted origins are still refused before counting');
  assert.equal(env.TELEMETRY_DB.counts.get('visit|2026-11-17'), 3);
});

test('admin logs the Analytics Engine error body when a query fails', async () => {
  const env = Object.assign(baseEnv(), {
    CF_ACCESS_TEAM_DOMAIN: accessDomain,
    CF_ACCESS_AUD: accessAud,
    CF_ACCOUNT_ID: 'mock-account-id',
    CF_ANALYTICS_API_TOKEN: 'mock-analytics-token',
    JWKS_FETCH: async () => Response.json({ keys: [accessJwk] }, { headers: { 'cache-control': 'max-age=300' } }),
    FETCH: async () => new Response('unknown table', { status: 422 }),
  });
  const token = await makeAccessToken();
  let response;
  const errors = await captureErrors(async () => {
    response = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/pages?days=7', { headers: { 'cf-access-jwt-assertion': token } }), env);
  });
  assert.equal(response.status, 500);
  assert.ok(errors.some((values) => values[0] === 'Analytics query failed' && values[1] === 422 && values[2] === 'unknown table'));
  assert.ok(errors.every((values) => !values.join(' ').includes('mock-analytics-token')));
});

test('active fails closed without Firebase config and rejects missing tokens', async () => {
  const noConfig = await post('/v1/active', { env: baseEnv() });
  assert.equal(noConfig.status, 503);
  const env = Object.assign(baseEnv(), { FIREBASE_PROJECT_ID: 'gfc-test' });
  const missingToken = await post('/v1/active', { env });
  assert.equal(missingToken.status, 401);
});

test('event allowlist rejects unknown names and fields', () => {
  assert.equal(ALLOWED_EVENTS.includes('page_view'), true);
  assert.equal(ALLOWED_EVENTS.includes('first_shape_drawn'), true);
  assert.equal(ALLOWED_EVENTS.includes('mesoscale_workspace_opened'), true);
  assert.equal(ALLOWED_EVENTS.includes('winter_workspace_opened'), true);
  assert.equal(ALLOWED_EVENTS.includes('winter_window_created'), true);
  assert.equal(ALLOWED_EVENTS.includes('winter_area_drawn'), true);
  for (const event of ['winter_window_updated', 'winter_window_deleted', 'winter_timeline_updated', 'winter_timeline_deleted']) {
    assert.equal(ALLOWED_EVENTS.includes(event), true, event);
  }
  assert.equal(ALLOWED_EVENTS.includes('winter_exported'), true);
  assert.equal(ALLOWED_EVENTS.includes('winter_sample_loaded'), true);
  assert.equal(ALLOWED_EVENTS.includes('winter_layout_used'), true);
  assert.equal(ALLOWED_EVENTS.includes('forecast_shared'), true);
  assert.equal(ALLOWED_EVENTS.includes('year_in_forecasting_opened'), true);
  assert.equal(ALLOWED_EVENTS.includes('account_activity_viewed'), true);
  assert.equal(ALLOWED_EVENTS.includes('year_in_forecasting_last_scene_reached'), true);
  assert.equal(ALLOWED_EVENTS.includes('year_in_forecasting_guess'), true);
  assert.equal(ALLOWED_EVENTS.includes('year_in_forecasting_voice_switched'), true);
  assert.equal(ALLOWED_EVENTS.includes('year_in_forecasting_card_downloaded'), true);
  for (const event of ['first_shape_drawn', 'mesoscale_workspace_opened']) {
    assert.deepEqual(validateEvent({ event, detail: 'mesoscale', version: '2.1.0' }), { event, detail: 'mesoscale', version: '2.1.0' });
  }
  assert.deepEqual(
    validateEvent({ event: 'year_in_forecasting_guess', detail: 'month-skip', version: '2.1.0' }),
    { event: 'year_in_forecasting_guess', detail: 'month-skip', version: '2.1.0' },
  );
  assert.deepEqual(validateEvent({ event: 'page_view', detail: '/forecast', version: '2.1.0' }), { event: 'page_view', detail: '/forecast', version: '2.1.0' });
  for (const body of [
    { event: 'unknown', version: '2.1.0' },
    { event: 'page_view', version: '2.1.0', uid: 'private' },
    { event: 'page_view', detail: 'bad?query', version: '2.1.0' },
    { event: 'page_view', detail: 'x'.repeat(81), version: '2.1.0' },
    { event: 'page_view', version: 'latest' },
    null,
    [],
    'page_view',
  ]) assert.equal(validateEvent(body), null);
});

test('event writes only approved blobs and one count, using country or XX', async () => {
  const env = baseEnv();
  const response = await post('/v1/event', { env, body: { event: 'page_view', detail: '/forecast', version: '2.1.0' } });
  assert.equal(response.status, 204);
  assert.deepEqual(env.TELEMETRY_EVENTS.points, [{ blobs: ['page_view', '/forecast', '2.1.0', 'US', 'web'], doubles: [1] }]);
  const fallback = await post('/v1/event', { env, body: { event: 'error_shown', version: '2.1' }, cf: {} });
  assert.equal(fallback.status, 204);
  assert.equal(env.TELEMETRY_EVENTS.points[1].blobs[3], 'XX');
});

test('desktop launches and platform markers are stored as a fifth blob, and browsers default to web', async () => {
  assert.equal(ALLOWED_EVENTS.includes('desktop_launch'), true);
  assert.deepEqual(CLIENT_PLATFORMS, ['web', 'desktop-windows', 'desktop-linux', 'desktop-mac', 'desktop-other']);
  const env = baseEnv();
  assert.equal((await post('/v1/event?platform=desktop-windows', { env, body: { event: 'desktop_launch', version: '2.1.0' } })).status, 204);
  assert.equal((await post('/v1/event?platform=desktop-mac', { env, body: { event: 'page_view', detail: '/forecast', version: '2.1.0' } })).status, 204);
  assert.equal((await post('/v1/event', { env, body: { event: 'page_view', detail: '/forecast', version: '2.1.0' } })).status, 204);
  assert.deepEqual(env.TELEMETRY_EVENTS.points.map((point) => point.blobs), [
    ['desktop_launch', '', '2.1.0', 'US', 'desktop-windows'],
    ['page_view', '/forecast', '2.1.0', 'US', 'desktop-mac'],
    ['page_view', '/forecast', '2.1.0', 'US', 'web'],
  ]);
});

test('an unknown platform marker is refused, and the marker does not change the body check', async () => {
  const env = baseEnv();
  const unknown = await post('/v1/event?platform=desktop-chromeos', { env, body: { event: 'page_view', version: '2.1.0' } });
  assert.equal(unknown.status, 400);
  assert.deepEqual(await unknown.json(), { error: 'Invalid platform' });
  assert.equal(env.TELEMETRY_EVENTS.points.length, 0);
  assert.equal(readClientPlatform(new Request('https://telemetry.gfcweather.com/v1/event?platform=web')), 'web');
  assert.equal(readClientPlatform(new Request('https://telemetry.gfcweather.com/v1/event?platform=')), null);
  assert.equal(readClientPlatform(new Request('https://telemetry.gfcweather.com/v1/event')), 'web');
  // A body-only request with no query marker is the same request an older Worker already accepts.
  assert.equal((await post('/v1/event', { env, body: { event: 'page_view', version: '2.1.0' } })).status, 204);
});

test('strict CORS, payload caps, and unauthenticated admin paths fail safely', async () => {
  const env = baseEnv();
  const preflight = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/v1/event', { method: 'OPTIONS', headers: { origin: 'https://app.gfcweather.com' } }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://app.gfcweather.com');
  const forbidden = await post('/v1/event', { env, headers: { origin: 'https://evil.example' }, body: { event: 'page_view', version: '2.1.0' } });
  assert.equal(forbidden.status, 403);
  const oversized = await post('/v1/event', { env, body: { event: 'page_view', version: '2.1.0', detail: 'x'.repeat(3000) } });
  assert.equal(oversized.status, 413);
  const adminMissing = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/overview'), env);
  assert.equal(adminMissing.status, 503);
  assert.equal(adminMissing.headers.get('cache-control'), 'no-store');
  const unknown = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/v1/nope', { method: 'POST', headers: { origin: 'https://app.gfcweather.com' } }), env);
  assert.equal(unknown.status, 404);
  assert.equal(unknown.headers.get('access-control-allow-origin'), 'https://app.gfcweather.com', 'unknown routes stay readable by allowed origins');
});

test('public request parsing rejects invalid JSON, invalid UTF-8, and other content types', async () => {
  const env = baseEnv();
  const invalidJson = new Request('https://telemetry.gfcweather.com/v1/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  const invalidUtf8 = new Request('https://telemetry.gfcweather.com/v1/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: new Uint8Array([0xff]) });
  const wrongType = new Request('https://telemetry.gfcweather.com/v1/event', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal((await fetchTelemetry(invalidJson, env)).status, 400);
  assert.equal((await fetchTelemetry(invalidUtf8, env)).status, 400);
  assert.equal((await fetchTelemetry(wrongType, env)).status, 400);
});

test('admin fails closed when Access configuration is absent', async () => {
  const env = Object.assign(baseEnv(), { CF_ACCOUNT_ID: 'mock-account', CF_ANALYTICS_API_TOKEN: 'mock-token' });
  const response = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/events?days=7'), env);
  assert.equal(response.status, 503);
});

test('per-IP throttling rejects a burst while allowing a separate IP', async () => {
  const env = baseEnv();
  let last;
  for (let index = 0; index < 60; index += 1) last = await post('/v1/event', { env, body: { event: 'error_shown', version: '2.1.0' }, headers: { 'cf-connecting-ip': '192.0.2.50' } });
  assert.equal(last.status, 204);
  const limited = await post('/v1/event', { env, body: { event: 'error_shown', version: '2.1.0' }, headers: { 'cf-connecting-ip': '192.0.2.50' } });
  assert.equal(limited.status, 429);
  const separateIp = await post('/v1/event', { env, body: { event: 'error_shown', version: '2.1.0' }, headers: { 'cf-connecting-ip': '192.0.2.51' } });
  assert.equal(separateIp.status, 204);
  const otherRoute = await post('/v1/visit', { env, headers: { 'cf-connecting-ip': '192.0.2.50' } });
  assert.equal(otherRoute.status, 204, 'a burst on one route does not starve the others');
});

test('telemetry stays available when IP or rate limiter is unavailable', async () => {
  const eventBody = { event: 'error_shown', version: '2.1.0' };
  const noBinding = baseEnv();
  delete noBinding.TELEMETRY_RATE_LIMITER;
  assert.equal((await post('/v1/event', { env: noBinding, body: eventBody })).status, 204);

  const noIp = baseEnv();
  assert.equal((await post('/v1/event', { env: noIp, body: eventBody, headers: { 'cf-connecting-ip': '' } })).status, 204);

  const brokenBinding = baseEnv();
  brokenBinding.TELEMETRY_RATE_LIMITER = { async limit() { throw new Error('unavailable'); } };
  assert.equal((await post('/v1/event', { env: brokenBinding, body: eventBody })).status, 204);
});

test('admin verifies Access JWT and queries Analytics Engine with mocked secrets', async () => {
  const env = Object.assign(baseEnv(), {
    CF_ACCESS_TEAM_DOMAIN: accessDomain,
    CF_ACCESS_AUD: accessAud,
    CF_ACCOUNT_ID: 'mock-account-id',
    CF_ANALYTICS_API_TOKEN: 'mock-analytics-token',
    JWKS_FETCH: async () => Response.json({ keys: [accessJwk] }, { headers: { 'cache-control': 'max-age=300' } }),
    FETCH: async (url, options) => {
      assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/mock-account-id/analytics_engine/sql');
      assert.equal(options.headers.authorization, 'Bearer mock-analytics-token');
      assert.match(options.body, /FROM gfc_telemetry_events /);
      assert.doesNotMatch(options.body, /events\.analyticsEngine|toDate\(/);
      assert.match(options.body, /blob1 = 'page_view'/);
      return Response.json({ data: [{ event: 'page_view', detail: '/forecast', version: '2.1.0', day: '2026-11-17', count: 3 }] });
    },
  });
  const token = await makeAccessToken();
  const response = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/events?days=7&event=page_view', { headers: { 'cf-access-jwt-assertion': token } }), env);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, [{ event: 'page_view', detail: '/forecast', version: '2.1.0', day: '2026-11-17', count: 3 }]);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('admin query builders validate filters and keep the endpoint queries separated', () => {
  assert.equal(parseDays(new URL('https://telemetry.gfcweather.com/admin/pages?days=14')), 14);
  assert.equal(parseDays(new URL('https://telemetry.gfcweather.com/admin/pages?days=91')), null);
  assert.deepEqual(parseEventFilters(new URL('https://telemetry.gfcweather.com/admin/events?event=page_view&version=2.1.0')), { event: 'page_view', version: '2.1.0' });
  assert.deepEqual(parseEventFilters(new URL('https://telemetry.gfcweather.com/admin/events?event=unknown')), { error: 'Unknown event' });
  assert.match(buildEventsQuery(7, 'page_view', '2.1.0'), /blob1 = 'page_view'.*blob3 = '2\.1\.0'/);
  assert.match(buildEventsQuery(7), /blob5 AS platform/);
  assert.match(buildEventsQuery(7), /GROUP BY event, detail, version, platform, day/);
  assert.match(buildPagesQuery(7), /blob1 = 'page_view'/);
  assert.match(buildLocationsQuery(7), /blob4 AS country/);
});

test('admin overview and each analytics route preserve their response shapes', async () => {
  const env = Object.assign(baseEnv(), { CF_ACCOUNT_ID: 'mock-account', CF_ANALYTICS_API_TOKEN: 'mock-token' });
  env.TELEMETRY_DB.counts.set('visit|2026-11-16', 4);
  env.TELEMETRY_DB.counts.set('visit|2026-10-18', 50);
  env.TELEMETRY_DB.counts.set('visit|2026-10-20', 6);
  env.TELEMETRY_DB.counts.set('active|2026-11-16', 2);
  env.FETCH = async (_url, options) => {
    const query = options.body;
    let values;
    if (query.includes('blob4 AS country')) values = [{ country: 'US', day: '2026-11-17', count: 5 }];
    else if (query.includes('blob2 AS page')) values = [{ page: '/forecast', version: '2.1.0', day: '2026-11-17', count: 3 }];
    else values = [{ event: 'page_view', detail: '/forecast', version: '2.1.0', day: '2026-11-17', count: 3 }];
    return Response.json({ data: values });
  };

  const overview = await readAdminData('/admin/overview', new URL('https://telemetry.gfcweather.com/admin/overview?days=7'), env, NOW);
  const summary = await overview.json();
  assert.deepEqual(summary.dailyVisitors, [{ kind: 'visit', day: '2026-11-16', count: 4 }]);
  assert.deepEqual(summary.dau, [{ kind: 'active', day: '2026-11-16', count: 2 }]);
  assert.equal(summary.roughMau, 4);
  assert.equal(summary.roughMauWindowDays, 7);
  assert.equal(summary.totalAccounts, null);
  assert.match(summary.overlapCaveat, /last 7 UTC days/);

  const ninetyDays = await readAdminData('/admin/overview', new URL('https://telemetry.gfcweather.com/admin/overview?days=90'), env, NOW);
  const ninetyDaySummary = await ninetyDays.json();
  assert.equal(ninetyDaySummary.roughMau, 10);
  assert.equal(ninetyDaySummary.roughMauWindowDays, 30);
  assert.ok(ninetyDaySummary.dailyVisitors.some((row) => row.day === '2026-10-18' && row.count === 50));
  assert.match(ninetyDaySummary.overlapCaveat, /last 30 UTC days/);

  const routes = [
    ['/admin/events', 'event'],
    ['/admin/pages', 'page'],
    ['/admin/locations', 'country'],
  ];
  for (const [path, key] of routes) {
    const response = await readAdminData(path, new URL(`https://telemetry.gfcweather.com${path}?days=7`), env, NOW);
    assert.equal(response.status, 200, path);
    const body = await response.json();
    assert.equal(body.days, 7);
    assert.equal(body.data[0][key], key === 'page' ? '/forecast' : key === 'country' ? 'US' : 'page_view');
  }
});

test('scheduled purge retains only the current dedupe day', async () => {
  const env = baseEnv();
  env.NOW = () => NOW;
  await recordUnique(env.TELEMETRY_DB, 'active', '2026-11-16', 'old');
  await recordUnique(env.TELEMETRY_DB, 'active', '2026-11-17', 'current');
  await worker.scheduled({}, env);
  assert.deepEqual([...env.TELEMETRY_DB.dedupe], ['active|2026-11-17|current']);
});

test('scheduled purge logs when the database binding is unconfigured', async () => {
  const errors = await captureErrors(() => worker.scheduled({}, {}));
  assert.deepEqual(errors, [['Telemetry dedupe purge failed: TELEMETRY_DB binding is not configured']]);
});

test('scheduled purge reports bound database failures without logging details', async () => {
  const env = baseEnv();
  env.TELEMETRY_DB.prepare = () => ({ bind() { return this; }, async run() { throw new Error('private failure details'); } });
  const errors = await captureErrors(() => assert.rejects(worker.scheduled({}, env), { message: 'Telemetry dedupe purge failed' }));
  assert.deepEqual(errors, [['Telemetry dedupe purge failed']]);
});

test('request failures are logged by error type only and answered with a service error', async () => {
  const env = baseEnv();
  env.TELEMETRY_EVENTS = { writeDataPoint() { throw new TypeError('secret detail 203.0.113.9'); } };
  let response;
  const errors = await captureErrors(async () => { response = await post('/v1/event', { env, body: { event: 'page_view', version: '2.1.0' } }); });
  assert.ok(response.status >= 500);
  assert.deepEqual(errors, [['Telemetry request failed', 'TypeError']]);
});

test('active throttles unauthenticated bursts before verifying any token', async () => {
  const env = Object.assign(baseEnv(), { FIREBASE_PROJECT_ID: 'gfc-test' });
  let last;
  for (let index = 0; index < 61; index += 1) last = await post('/v1/active', { env, headers: { 'cf-connecting-ip': '192.0.2.77' } });
  assert.equal(last.status, 429);
});

test('event and visit requests are throttled before their bodies are read', async () => {
  const env = baseEnv();
  const badEvent = () => post('/v1/event', { env, body: { event: 'nope' }, headers: { 'cf-connecting-ip': '192.0.2.88' } });
  let last;
  for (let index = 0; index < 61; index += 1) last = await badEvent();
  assert.equal(last.status, 429, 'invalid payloads count against the limiter');
});

test('analytics-backed admin routes stay unavailable without analytics credentials', async () => {
  const env = { TELEMETRY_DB: new FakeD1() };
  const response = await readAdminData('/admin/events', new URL('https://telemetry.gfcweather.com/admin/events'), env, Date.UTC(2026, 10, 17));
  assert.equal(response.status, 503);
});

function usageEnv() {
  return Object.assign(baseEnv(), {
    CF_ACCESS_TEAM_DOMAIN: accessDomain,
    CF_ACCESS_AUD: accessAud,
    JWKS_FETCH: async () => Response.json({ keys: [accessJwk] }, { headers: { 'cache-control': 'max-age=300' } }),
  });
}

test('the usage dashboard sits behind Access and /admin redirects to /admin/', async () => {
  const redirect = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin'), usageEnv());
  assert.equal(redirect.status, 308);
  assert.equal(new URL(redirect.headers.get('location')).pathname, '/admin/');
  const withQuery = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin?days=7'), usageEnv());
  assert.equal(new URL(withQuery.headers.get('location')).search, '?days=7', 'the redirect keeps the query string');
  const anonymous = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/'), usageEnv());
  assert.ok([401, 403].includes(anonymous.status), 'the page is not served without an Access token');
  const unconfigured = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/'), baseEnv());
  assert.equal(unconfigured.status, 503, 'the page fails closed without Access configuration');
});

test('the usage dashboard is a self-contained page with a strict content security policy', async () => {
  const token = await makeAccessToken();
  const response = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/', { headers: { 'cf-access-jwt-assertion': token } }), usageEnv());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  const csp = response.headers.get('content-security-policy');
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce, 'a per-response script nonce is set');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  const html = await response.text();
  assert.ok(html.includes(`<script nonce="${nonce}">`));
  assert.ok(html.includes('GFC Usage'));
  assert.doesNotMatch(html, /\sstyle=/, 'inline style attributes would be blocked by the policy');
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|@import|innerHTML|insertAdjacentHTML/);
  const other = await fetchTelemetry(new Request('https://telemetry.gfcweather.com/admin/', { headers: { 'cf-access-jwt-assertion': token } }), usageEnv());
  assert.notEqual(/script-src 'nonce-([^']+)'/.exec(other.headers.get('content-security-policy') ?? '')?.[1], nonce, 'nonce changes per response');
});

function digestDb(rows) {
  return {
    prepare(sql) {
      const statement = {
        args: [],
        bind(...values) { statement.args = values; return statement; },
        all: async () => {
          if (sql.includes('MAX(count)')) {
            const prior = rows.filter((row) => row.day < statement.args[0]);
            return { results: ['visit', 'active'].map((kind) => prior.filter((row) => row.kind === kind)).filter((list) => list.length).map((list) => ({ kind: list[0].kind, best: Math.max(...list.map((row) => row.count)), days: list.length })) };
          }
          const [from, to] = statement.args;
          return { results: rows.filter((row) => row.day >= from && row.day <= to) };
        },
        run: async () => ({ meta: { changes: 0 } }),
      };
      assert.ok(sql.includes('telemetry_daily_counts') || sql.startsWith('DELETE'), sql);
      return statement;
    },
  };
}

function dayRows(kind, counts, endDay) {
  // counts[0] is endDay, counts[1] the day before, and so on.
  return counts.map((count, offset) => ({ kind, day: new Date(Date.parse(`${endDay}T00:00:00Z`) - offset * 86_400_000).toISOString().slice(0, 10), count }));
}

function digestEnv(rows, extra = {}) {
  const posts = [];
  const env = {
    TELEMETRY_DB: digestDb(rows),
    TELEMETRY_DISCORD_WEBHOOK_URL: 'https://discord.example/telemetry',
    FETCH: async (url, init) => {
      if (String(url).startsWith('https://discord.example/')) { posts.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }
      return extra.analytics ? extra.analytics(url, init) : new Response('no', { status: 500 });
    },
    ...extra.env,
  };
  return { env, posts };
}

// Tuesday 2026-11-17 13:00 UTC digests Monday 2026-11-16.
const DIGEST_TUESDAY = Date.UTC(2026, 10, 17, 13);
const DIGEST_MONDAY = Date.UTC(2026, 10, 16, 13);

test('the 13:00 UTC cron posts a daily digest with a 7-day comparison and a new record', async () => {
  const rows = [...dayRows('visit', [30, 10, 10, 10, 10, 10, 10, 10, 20], '2026-11-16'), ...dayRows('active', [5, 5, 5, 5, 5, 5, 5, 5], '2026-11-16')];
  const { env, posts } = digestEnv(rows, { env: { NOW: () => DIGEST_TUESDAY } });
  await worker.scheduled({ cron: '0 13 * * *' }, env);
  assert.equal(posts.length, 1);
  const [payload] = posts;
  assert.deepStrictEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.thread_name, 'Daily usage 2026-11-16', 'forum webhooks get a thread per digest');
  assert.equal('applied_tags' in payload, false);
  assert.equal(payload.content, '🏆 New record: 30 visitors (previous best 20)');
  assert.equal(payload.embeds[0].title, 'GFC daily usage · 2026-11-16 (UTC)');
  const description = payload.embeds[0].description;
  assert.match(description, /\*\*Visitors:\*\* 30 \(\+200% vs 7-day avg 10\)/);
  assert.match(description, /\*\*Active users:\*\* 5 \(\+0% vs 7-day avg 5\)/);
  assert.match(description, /\*\*Last 7 days \(summed daily counts\):\*\* 90 visitors · 35 active users/);
  assert.match(description, /Feature and page breakdown unavailable/);
  assert.doesNotMatch(description, /Week over week/, 'trends are Monday-only');
});

test('a day that only ties the best is not a record, and an unset webhook is a no-op', async () => {
  const rows = dayRows('visit', [20, 20, 5], '2026-11-16');
  const tie = digestEnv(rows, { env: { NOW: () => DIGEST_TUESDAY } });
  await worker.scheduled({ cron: '0 13 * * *' }, tie.env);
  assert.equal(tie.posts[0].content, '');
  const unset = digestEnv(rows, { env: { NOW: () => DIGEST_TUESDAY, TELEMETRY_DISCORD_WEBHOOK_URL: undefined } });
  await worker.scheduled({ cron: '0 13 * * *' }, unset.env);
  assert.equal(unset.posts.length, 0);
});

test('Monday digests add week-over-week trends and feature movers from Analytics Engine', async () => {
  const rows = [...dayRows('visit', [...Array(7).fill(20), ...Array(7).fill(10)], '2026-11-15'), ...dayRows('active', [...Array(7).fill(4), ...Array(7).fill(8)], '2026-11-15')];
  const queries = [];
  const analytics = async (url, init) => {
    queries.push(init.body);
    return Response.json({ data: [
      { event: 'forecast_created', detail: '', day: '2026-11-15', count: 12 },
      { event: 'forecast_exported', detail: 'png', day: '2026-11-15', count: 3 },
      { event: 'page_view', detail: '/forecast', day: '2026-11-15', count: 40 },
      { event: 'page_view', detail: '/', day: '2026-11-15', count: 9 },
      { event: 'forecast_exported', detail: 'png', day: '2026-11-05', count: 10 },
      { event: 'forecast_created', detail: '', day: '2026-11-16', count: 99 },
    ] });
  };
  const { env, posts } = digestEnv(rows, { analytics, env: { NOW: () => DIGEST_MONDAY, CF_ACCOUNT_ID: 'acct', CF_ANALYTICS_API_TOKEN: 'token' } });
  await worker.scheduled({ cron: '0 13 * * *' }, env);
  assert.match(queries[0], /FROM gfc_telemetry_events WHERE timestamp >= NOW\(\) - INTERVAL '15' DAY/);
  const description = posts[0].embeds[0].description;
  assert.match(description, /\*\*Top features:\*\* forecast created 12 · forecast exported 3/, 'today\'s partial day is excluded');
  assert.match(description, /\*\*Top pages:\*\* \/forecast 40 · \/ 9/);
  assert.match(description, /Visitors: 140 vs 70 \(\+100%\)/);
  assert.match(description, /Active users: 28 vs 56 \(-50%\)/);
  assert.match(description, /Biggest movers: forecast created \+12 · forecast exported -7/);
});

test('the digest keeps beta apart: live numbers, records, features and pages stay live, and beta gets a short section', async () => {
  const rows = [
    ...dayRows('visit', [30, 10, 10, 10, 10, 10, 10, 10, 20], '2026-11-16'),
    ...dayRows('active', [5, 5, 5, 5, 5, 5, 5, 5], '2026-11-16'),
    ...dayRows('beta_visit', [8, 4, 4, 4, 4, 4, 4, 4, 2], '2026-11-16'),
    ...dayRows('beta_active', [3, 1, 1, 1, 1, 1, 1, 1, 1], '2026-11-16'),
  ];
  const queries = [];
  const analytics = async (url, init) => {
    queries.push(init.body);
    return Response.json({ data: [
      { event: 'forecast_created', detail: '', beta: 0, day: '2026-11-16', count: 12 },
      { event: 'forecast_created', detail: '', beta: 1, day: '2026-11-16', count: 5 },
      { event: 'page_view', detail: '/', beta: 0, day: '2026-11-16', count: 40 },
      { event: 'page_view', detail: '/forecast', beta: 1, day: '2026-11-16', count: 9 },
    ] });
  };
  const { env, posts } = digestEnv(rows, { analytics, env: { NOW: () => DIGEST_TUESDAY, CF_ACCOUNT_ID: 'acct', CF_ANALYTICS_API_TOKEN: 'token' } });
  await worker.scheduled({ cron: '0 13 * * *' }, env);
  assert.match(queries[0], /if\(position\('-beta' IN blob3\) > 0, 1, 0\) AS beta/, 'the events query groups by a documented beta flag, not every app version');
  assert.match(queries[0], /GROUP BY event, detail, beta, day/);
  const [payload] = posts;
  assert.equal(payload.content, '🏆 New record: 30 visitors (previous best 20)', 'records are live only');
  const description = payload.embeds[0].description;
  assert.match(description, /\*\*Visitors:\*\* 30 \(\+200% vs 7-day avg 10\)/);
  assert.match(description, /\*\*Active users:\*\* 5 /);
  assert.match(description, /\*\*Top features:\*\* forecast created 12\b/, 'beta features are not in the live list');
  assert.match(description, /\*\*Top pages:\*\* \/ 40(?!\d)/, 'beta pages are not in the live list');
  assert.doesNotMatch(description, /\/forecast/);
  assert.match(description, /\*\*Beta\*\* \(beta\.gfcweather\.com, counted apart from the live numbers above\)/);
  assert.match(description, /\*\*Beta visitors:\*\* 8 \(\+100% vs 7-day avg 4\)/);
  assert.match(description, /\*\*Beta active users:\*\* 3 \(\+200% vs 7-day avg 1\)/);
  assert.match(description, /\*\*Beta top features:\*\* forecast created 5/);
});

test('the digest reads the beta flag whether Analytics Engine returns a number or a numeric string', async () => {
  // "0" is truthy in JavaScript, so the live row must be read with Number(), not as a boolean.
  for (const [liveFlag, betaFlag] of [[0, 1], ['0', '1']]) {
    const analytics = async () => Response.json({ data: [
      { event: 'forecast_created', detail: '', beta: liveFlag, day: '2026-11-16', count: 12 },
      { event: 'forecast_created', detail: '', beta: betaFlag, day: '2026-11-16', count: 5 },
    ] });
    const { env, posts } = digestEnv(dayRows('beta_visit', [8], '2026-11-16'), { analytics, env: { NOW: () => DIGEST_TUESDAY, CF_ACCOUNT_ID: 'acct', CF_ANALYTICS_API_TOKEN: 'token' } });
    await worker.scheduled({ cron: '0 13 * * *' }, env);
    const description = posts[0].embeds[0].description;
    assert.match(description, /\*\*Top features:\*\* forecast created 12\b/, `live flag ${JSON.stringify(liveFlag)}`);
    assert.match(description, /\*\*Beta top features:\*\* forecast created 5\b/, `beta flag ${JSON.stringify(betaFlag)}`);
  }
});

test('the admin overview keeps showing only the live visit and active kinds', async () => {
  const env = baseEnv();
  env.TELEMETRY_DB.counts.set('visit|2026-11-17', 4);
  env.TELEMETRY_DB.counts.set('active|2026-11-17', 2);
  env.TELEMETRY_DB.counts.set('beta_visit|2026-11-17', 9);
  env.TELEMETRY_DB.counts.set('beta_active|2026-11-17', 6);
  const response = await readAdminData('/admin/overview', new URL('https://telemetry.gfcweather.com/admin/overview?days=7'), env, NOW);
  const overview = await response.json();
  assert.deepEqual(overview.dailyVisitors, [{ kind: 'visit', day: '2026-11-17', count: 4 }]);
  assert.deepEqual(overview.dau, [{ kind: 'active', day: '2026-11-17', count: 2 }]);
  assert.equal(overview.roughMau, 4);
});

test('a digest with no beta traffic still shows the beta section, at zero', async () => {
  const { env, posts } = digestEnv(dayRows('visit', [3], '2026-11-16'), { env: { NOW: () => DIGEST_TUESDAY } });
  await worker.scheduled({ cron: '0 13 * * *' }, env);
  assert.match(posts[0].embeds[0].description, /\*\*Beta visitors:\*\* 0/);
  assert.match(posts[0].embeds[0].description, /Feature and page breakdown unavailable/);
});

test('digest failures are logged without the webhook URL and never break the purge cron', async () => {
  const { env } = digestEnv(dayRows('visit', [1], '2026-11-16'), { env: { NOW: () => DIGEST_TUESDAY, FETCH: async () => new Response('no', { status: 500 }) } });
  const errors = await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, env));
  assert.deepStrictEqual(errors, [['Telemetry Discord digest failed', 'Discord webhook returned 500']]);
  assert.ok(!JSON.stringify(errors).includes('discord.example'));
  const purgeDb = new FakeD1();
  await worker.scheduled({ cron: '0 0 * * *' }, { TELEMETRY_DB: purgeDb, NOW: () => NOW });
  assert.ok(purgeDb.executions.some((item) => item.sql.startsWith('DELETE FROM telemetry_dedupe')));
  const unknownDb = new FakeD1();
  const unknown = await captureErrors(() => worker.scheduled({ cron: '5 5 * * *' }, { TELEMETRY_DB: unknownDb, NOW: () => NOW }));
  assert.deepStrictEqual(unknown, [['Telemetry scheduled run skipped: unknown cron', '5 5 * * *']]);
  assert.equal(unknownDb.executions.length, 0);
});

test('records compare against the all-time best, not just the last two weeks', async () => {
  const rows = [...dayRows('visit', [25, 10, 10], '2026-11-16'), { kind: 'visit', day: '2026-09-01', count: 40 }];
  const { env, posts } = digestEnv(rows, { env: { NOW: () => DIGEST_TUESDAY } });
  await worker.scheduled({ cron: '0 13 * * *' }, env);
  assert.equal(posts[0].content, '');
});

test('a text-channel digest webhook that rejects thread_name gets one retry without it', async () => {
  const posts = [];
  const env = {
    TELEMETRY_DB: digestDb(dayRows('visit', [3, 2], '2026-11-16')),
    TELEMETRY_DISCORD_WEBHOOK_URL: 'https://discord.example/text',
    NOW: () => DIGEST_TUESDAY,
    FETCH: async (_url, init) => {
      const body = JSON.parse(init.body);
      posts.push(body);
      return 'thread_name' in body ? new Response('thread_name is only for forum channels', { status: 400 }) : new Response(null, { status: 204 });
    },
  };
  const errors = await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, env));
  assert.deepStrictEqual(errors, []);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].thread_name, 'Daily usage 2026-11-16');
  assert.equal('thread_name' in posts[1], false);
  assert.deepStrictEqual(posts[1].allowed_mentions, { parse: [] });
});

test('the daily digest and its record line ping only DISCORD_PING_USER_ID', async () => {
  const rows = dayRows('visit', [9, 4, 3], '2026-11-16');
  const { env, posts } = digestEnv(rows, { env: { NOW: () => DIGEST_TUESDAY, DISCORD_PING_USER_ID: '525942394986823685' } });
  await worker.scheduled({ cron: '0 13 * * *' }, env);
  assert.equal(posts[0].content, '<@525942394986823685> 🏆 New record: 9 visitors (previous best 4)');
  assert.deepStrictEqual(posts[0].allowed_mentions, { parse: [], users: ['525942394986823685'] });
  const quiet = digestEnv(dayRows('visit', [1, 4], '2026-11-16'), { env: { NOW: () => DIGEST_TUESDAY, DISCORD_PING_USER_ID: '525942394986823685' } });
  await worker.scheduled({ cron: '0 13 * * *' }, quiet.env);
  assert.equal(quiet.posts[0].content, '<@525942394986823685>', 'a digest without a record still pings');
});

test('a missing or unauthorized digest webhook fails fast without a retry', async () => {
  let attempts = 0;
  const env = { TELEMETRY_DB: digestDb([]), TELEMETRY_DISCORD_WEBHOOK_URL: 'https://discord.example/gone', NOW: () => DIGEST_TUESDAY, FETCH: async () => { attempts += 1; return new Response('Unknown Webhook', { status: 404 }); } };
  const errors = await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, env));
  assert.equal(attempts, 1);
  assert.deepStrictEqual(errors, [['Telemetry Discord digest failed', 'Discord webhook returned 404']]);
});

test('the digest cron is a quiet no-op without a webhook and names the missing database otherwise', async () => {
  assert.deepStrictEqual(await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, {})), []);
  const errors = await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, { TELEMETRY_DISCORD_WEBHOOK_URL: 'https://discord.example/telemetry' }));
  assert.deepStrictEqual(errors, [['Telemetry Discord digest skipped: TELEMETRY_DB binding is not configured']]);
});

test('an Analytics Engine failure is logged and the digest still posts without the breakdown', async () => {
  const { env, posts } = digestEnv(dayRows('visit', [2, 1], '2026-11-16'), { env: { NOW: () => DIGEST_TUESDAY, CF_ACCOUNT_ID: 'acct', CF_ANALYTICS_API_TOKEN: 'token' }, analytics: async () => new Response('bad token', { status: 403 }) });
  const errors = await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, env));
  assert.ok(errors.some((entry) => entry[0] === 'Telemetry digest events unavailable'));
  assert.ok(!JSON.stringify(errors).includes('discord.example'));
  assert.match(posts[0].embeds[0].description, /Feature and page breakdown unavailable/);
});

test('withPing tolerates a missing env or payload', () => {
  assert.equal(withPing(undefined, null), null);
  const payload = { content: 'x', allowed_mentions: { parse: [] } };
  assert.deepStrictEqual(withPing(undefined, payload), payload);
});

test('sendDailyDigest called directly without a database fails with a sanitized error', async () => {
  await assert.rejects(sendDailyDigest({ TELEMETRY_DISCORD_WEBHOOK_URL: 'https://discord.example/telemetry' }, DIGEST_TUESDAY), { message: 'TELEMETRY_DB binding is not configured' });
  assert.equal(await sendDailyDigest({}, DIGEST_TUESDAY), 'disabled');
});

test('the digest resolves the dashboard URL from env with a default fallback', async () => {
  const cases = [
    ['configured', 'https://example.test/admin/', 'https://example.test/admin/'],
    ['unset', undefined, DEFAULT_DASHBOARD_URL],
    ['empty', '', DEFAULT_DASHBOARD_URL],
    ['whitespace-only', '  \n', DEFAULT_DASHBOARD_URL],
    ['padded', ' https://example.test/admin/\n', 'https://example.test/admin/'],
  ];
  for (const [label, value, expected] of cases) {
    const { env, posts } = digestEnv([], { env: { NOW: () => DIGEST_TUESDAY, TELEMETRY_DASHBOARD_URL: value } });
    await worker.scheduled({ cron: '0 13 * * *' }, env);
    assert.equal(posts[0].embeds[0].url, expected, label);
  }
});

test('the Wrangler cron triggers match the crons the scheduled handler routes', async () => {
  const config = JSON.parse(await readFile(new URL('./wrangler.telemetry.jsonc', import.meta.url), 'utf8'));
  assert.deepStrictEqual([...config.triggers.crons].sort(), [PURGE_CRON, DIGEST_CRON].sort());
});

test('the digest events query only accepts an integer day window', () => {
  assert.match(buildEventsDigestQuery(15), /INTERVAL '15' DAY/);
  for (const days of [0, 91, 1.5, '2; DROP', NaN]) assert.throws(() => buildEventsDigestQuery(days), RangeError);
});

test('a digest 400 about something other than forum fields is not retried', async () => {
  let attempts = 0;
  const env = { TELEMETRY_DB: digestDb([]), TELEMETRY_DISCORD_WEBHOOK_URL: 'https://discord.example/text', NOW: () => DIGEST_TUESDAY, FETCH: async () => { attempts += 1; return Response.json({ code: 50035, message: 'Invalid Form Body', errors: { embeds: { 0: { description: { _errors: [{ code: 'BASE_TYPE_MAX_LENGTH' }] } } } } }, { status: 400 }); } };
  const errors = await captureErrors(() => worker.scheduled({ cron: '0 13 * * *' }, env));
  assert.equal(attempts, 1);
  assert.deepStrictEqual(errors, [['Telemetry Discord digest failed', 'Discord webhook returned 400']]);
});

test('a signed-in Clerk session pings the active counter from an authorized app origin', async () => {
  const key = await clerkSigningKey();
  const env = Object.assign(activeEnv('https://beta.gfcweather.com,https://app.gfcweather.com'), clerkEnv(key.publicPem));
  const response = await post('/v1/active', { env, headers: { origin: 'https://app.gfcweather.com', authorization: `Bearer ${await clerkSessionToken({}, key)}` } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://app.gfcweather.com');
  assert.equal(env.TELEMETRY_DB.counts.get('active|2026-11-17'), 1);
});

test('a Clerk session signed by an unknown key does not reach the active counter', async () => {
  const trusted = await clerkSigningKey();
  const env = Object.assign(activeEnv('https://beta.gfcweather.com,https://app.gfcweather.com'), clerkEnv(trusted.publicPem));
  const attacker = await clerkSigningKey();
  const response = await post('/v1/active', { env, headers: { origin: 'https://app.gfcweather.com', authorization: `Bearer ${await clerkSessionToken({}, attacker)}` } });
  assert.equal(response.status, 401);
  assert.equal(env.TELEMETRY_DB.counts.get('active|2026-11-17'), undefined);
});
