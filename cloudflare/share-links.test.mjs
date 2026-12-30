import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { __test } from './beta-clerk-d1-worker.mjs';
import { parseJsonc } from './jsonc-test-helper.mjs';
import { resolveFlag } from '../server/lib/flags.js';
import { purgeExpiredShareLinks, handlePublicShareLinkRequest, MAX_ACTIVE_SHARE_LINKS, MAX_SHARE_SNAPSHOT_BYTES, SHARE_LINK_LIFETIME_MS } from './share-links.mjs';
import { parseShareRequest } from './share-snapshot.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwtKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const ORIGIN = 'https://beta.gfcweather.com';
const USER = 'user_share_a';
const OTHER = 'user_share_b';

beforeEach(() => __test.clearAuthCache());

const createToken = (sub) => {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const content = `${encode({ alg: 'RS256', typ: 'JWT', cat: 'cl_B7d4PD111AAA' })}.${encode({
    iss: 'https://test.clerk.accounts.dev', sub, sid: `sess_${sub}`, iat: now, nbf: now - 1, exp: now + 300, azp: ORIGIN,
  })}`;
  return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
};

/** A D1 binding over a real SQLite database with every Worker migration applied. */
async function createD1() {
  const sqlite = new DatabaseSync(':memory:');
  const directory = new URL('./migrations/', import.meta.url);
  for (const name of (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()) {
    sqlite.exec(await readFile(new URL(name, directory), 'utf8'));
  }
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...params).changes) } }),
  });
  const insertUser = sqlite.prepare(`INSERT INTO users (clerk_id, email, email_verified, display_name, migration_status, created_at, updated_at)
    VALUES (?, ?, 1, 'Test Person', 'complete', '2026-10-01', '2026-10-01')`);
  for (const id of [USER, OTHER]) insertUser.run(id, `${id}@example.com`);
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    batch: async (statements) => { const results = []; for (const item of statements) results.push(await item.run()); return results; },
  };
}

const createEnv = async (overrides = {}) => ({
  DB: await createD1(),
  GFC_FLAG_TARGET: 'local',
  PUBLIC_ORIGIN: ORIGIN,
  CLERK_AUTHORIZED_PARTIES: ORIGIN,
  CLERK_JWT_KEY: jwtKey,
  CLERK_SECRET_KEY: 'sk_test_worker',
  SHARE_LINK_CREATE_RATE_LIMIT: { limit: async () => ({ success: true }) },
  SHARE_LINK_READ_RATE_LIMIT: { limit: async () => ({ success: true }) },
  SHARE_LINK_REPORT_RATE_LIMIT: { limit: async () => ({ success: true }) },
  FIRESTORE_SNAPSHOT: { get: async () => null, delete: async () => {} },
  ...overrides,
});

const withClerkProfiles = async (action) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const id = decodeURIComponent(String(input).split('/').pop());
    return Response.json({
      id, first_name: 'Test', last_name: 'Person', primary_email_address_id: 'email_1',
      email_addresses: [{ id: 'email_1', email_address: `${id}@example.com`, verification: { status: 'verified' } }],
    });
  };
  try { return await action(); } finally { globalThis.fetch = originalFetch; }
};

const call = (env, path, { method = 'GET', body, user = USER } = {}) => withClerkProfiles(() => worker.fetch(new Request(`${ORIGIN}${path}`, {
  method,
  headers: { ...(user ? { Authorization: `Bearer ${createToken(user)}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
  ...(body ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
}), env));

const polygon = (properties = {}) => ({
  type: 'Feature', id: 'f1', properties: { outlookType: 'tornado', probability: '2%', isSignificant: false, ...properties },
  geometry: { type: 'Polygon', coordinates: [[[-97, 35], [-96, 35], [-96, 36], [-97, 35]]] },
});
const day = (number = 1, overrides = {}) => ({
  day: number, validDate: '2026-10-15', issueDate: '2026-10-15', issuanceTime: '1630Z',
  outlooks: number <= 2 ? { tornado: [['2%', [polygon()]]] } : number === 3 ? { totalSevere: [['5%', [polygon()]]] } : { 'day4-8': [['15%', [polygon()]]] },
  ...overrides,
});
const snapshot = (overrides = {}) => ({ schemaVersion: 1, workspaceId: 'severe', cycleDate: '2026-10-15', days: [day(1)], ...overrides });
const shareBody = (overrides = {}, snapshotOverrides = {}) => ({ displayName: 'Storm Fan', snapshot: snapshot(snapshotOverrides), ...overrides });
const create = (env, body = shareBody(), options = {}) => call(env, '/api/share-links', { method: 'POST', body, ...options });
const createId = async (env, ...args) => (await (await create(env, ...args)).json()).link.id;
const readShare = (env, id) => call(env, `/api/shares/${id}`, { user: null });
const rowCount = (env) => env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_links').get().count;
const expire = (env, id) => env.DB.sqlite.prepare("UPDATE share_links SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(id);

test('the shareLinks flag is on for local and beta, never for a release target', () => {
  for (const target of ['local', 'beta']) assert.equal(resolveFlag('shareLinks', target), true, target);
  for (const target of ['staging', 'production']) assert.equal(resolveFlag('shareLinks', target), false, target);
});

/** Calls every share route with the flag target that a committed Worker config deploys with. */
const callEveryShareRoute = async (configFile) => {
  const config = parseJsonc(await readFile(new URL(configFile, import.meta.url), 'utf8'));
  const env = await createEnv({ GFC_FLAG_TARGET: config.vars.GFC_FLAG_TARGET, ADMIN_CLERK_ID_ALLOWLIST: 'admin_user' });
  const id = 'A'.repeat(22);
  const routes = [
    ['POST', '/api/share-links', { body: shareBody() }],
    ['GET', '/api/share-links', {}],
    ['DELETE', `/api/share-links/${id}`, {}],
    ['GET', `/api/shares/${id}`, { user: null }],
    ['POST', `/api/shares/${id}/report`, { user: null, body: { reason: 'spam' } }],
    ['POST', '/api/admin/share-links/disable', { user: 'admin_user', body: { id } }],
  ];
  const statuses = [];
  for (const [method, path, options] of routes) statuses.push((await call(env, path, { method, ...options })).status);
  return statuses;
};

test('the production Worker config exposes no share route, admin and report included', async () => {
  assert.deepEqual(await callEveryShareRoute('./wrangler.production.clerk-d1.jsonc'), [404, 404, 404, 404, 404, 404]);
});

test('the beta Worker config serves share links', async () => {
  const [created, listed] = await callEveryShareRoute('./wrangler.beta.clerk-d1.jsonc');
  assert.deepEqual([created, listed], [201, 200]);
});

for (const [label, target] of [['staging', 'staging'], ['production', 'production'], ['an unset target', undefined], ['an unknown target', 'bogus']]) {
  test(`every share route answers 404 on ${label}`, async () => {
    const env = await createEnv({ GFC_FLAG_TARGET: target });
    const id = 'A'.repeat(22);
    for (const [method, path] of [['POST', '/api/share-links'], ['GET', '/api/share-links'], ['DELETE', `/api/share-links/${id}`], ['GET', `/api/shares/${id}`]]) {
      const response = await call(env, path, { method, body: method === 'POST' ? shareBody() : undefined });
      assert.equal(response.status, 404, `${method} ${path}`);
    }
    assert.equal(rowCount(env), 0);
  });
}

test('both Worker configs name their flag target and declare the share rate limits', async () => {
  for (const [file, target] of [['./wrangler.beta.clerk-d1.jsonc', 'beta'], ['./wrangler.production.clerk-d1.jsonc', 'production']]) {
    const config = parseJsonc(await readFile(new URL(file, import.meta.url), 'utf8'));
    assert.equal(config.vars.GFC_FLAG_TARGET, target);
    assert.equal(config.ratelimits.find((entry) => entry.name === 'SHARE_LINK_CREATE_RATE_LIMIT').simple.limit, 10);
    assert.equal(config.ratelimits.find((entry) => entry.name === 'SHARE_LINK_READ_RATE_LIMIT').simple.limit, 120);
    const reportLimit = config.ratelimits.find((entry) => entry.name === 'SHARE_LINK_REPORT_RATE_LIMIT');
    assert.equal(reportLimit.simple.limit, 5);
    assert.equal(reportLimit.simple.period, 60);
  }
});

test('creating, listing and revoking a link require a signed-in user', async () => {
  const env = await createEnv();
  assert.equal((await create(env, shareBody(), { user: null })).status, 401);
  assert.equal((await call(env, '/api/share-links', { user: null })).status, 401);
  assert.equal((await call(env, `/api/share-links/${'A'.repeat(22)}`, { method: 'DELETE', user: null })).status, 401);
});

test('a created link is random, lasts seven days and is readable without an account', async () => {
  const env = await createEnv();
  const response = await create(env);
  assert.equal(response.status, 201);
  const { link } = await response.json();
  assert.match(link.id, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(Date.parse(link.expiresAt) - Date.parse(link.createdAt), SHARE_LINK_LIFETIME_MS);
  assert.equal(SHARE_LINK_LIFETIME_MS, 7 * 24 * 3600_000);
  assert.deepEqual(link.days, [1]);

  const read = await readShare(env, link.id);
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(read.headers.get('Cache-Control'), 'no-store');
  const text = await read.text();
  assert.doesNotMatch(text, /@|user_share_a/);
  const { share } = JSON.parse(text);
  assert.equal(share.displayName, 'Storm Fan');
  assert.equal(share.snapshot.days[0].outlooks.tornado[0][1][0].geometry.type, 'Polygon');
  assert.notEqual(await createId(env), link.id);
});

test('the server rebuilds the snapshot and keeps nothing it did not ask for', async () => {
  const env = await createEnv();
  const feature = polygon({ outlookType: 'hail', probability: '60%', note: 'private@example.com', derivedFrom: 'x' });
  const id = await createId(env, shareBody({}, { days: [day(1, {
    outlooks: { tornado: [['2%', [feature]]], wind: [] },
    discussion: { mode: 'diy', validStart: '2026-10-15T16:30', validEnd: '2026-10-16T12:00', diyContent: 'Hello' },
  })] }));
  const { share } = await (await readShare(env, id)).json();
  assert.deepEqual(share.snapshot.days[0].outlooks, { tornado: [['2%', [{
    type: 'Feature', geometry: feature.geometry, properties: { outlookType: 'tornado', probability: '2%', isSignificant: false },
  }]]] });
  assert.equal(share.snapshot.days[0].discussion.forecasterName, 'Storm Fan');
});

test('the display name is trimmed, defaults when empty and never accepts an address', async () => {
  const env = await createEnv();
  const named = await createId(env, shareBody({ displayName: '  Sky  ' }));
  assert.equal((await (await readShare(env, named)).json()).share.displayName, 'Sky');
  const anonymous = await createId(env, shareBody({ displayName: '' }));
  assert.equal((await (await readShare(env, anonymous)).json()).share.displayName, 'A GFC forecaster');
  for (const displayName of ['me@example.com', 'x'.repeat(81), 'a\u0000b', 7]) {
    assert.equal((await create(env, shareBody({ displayName }))).status, 400, String(displayName));
  }
});

const invalidSnapshots = {
  'an unknown schema version': snapshot({ schemaVersion: 2 }),
  'a workspace not yet supported': snapshot({ workspaceId: 'mesoscale' }),
  'a bad cycle date': snapshot({ cycleDate: 'today' }),
  'a cycle date that is not a string': snapshot({ cycleDate: ['2026-10-15'] }),
  'an unclosed polygon ring': snapshot({ days: [day(1, { outlooks: { tornado: [['2%', [{ ...polygon(), geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] } }]]] } })] }),
  'an unclosed ring in a multipolygon': snapshot({ days: [day(1, { outlooks: { tornado: [['2%', [{ ...polygon(), geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 1]]]] } }]]] } })] }),
  'an unknown top-level key': snapshot({ email: 'a@example.com' }),
  'no days': snapshot({ days: [] }),
  'a repeated day': snapshot({ days: [day(1), day(1)] }),
  'day 9': snapshot({ days: [day(1, { day: 9 })] }),
  'an unknown day key': snapshot({ days: [day(1, { customLayers: {} })] }),
  'an outlook that day does not have': snapshot({ days: [day(4, { outlooks: { tornado: [] } })] }),
  'a non-polygon geometry': snapshot({ days: [day(1, { outlooks: { tornado: [['2%', [{ ...polygon(), geometry: { type: 'Point', coordinates: [0, 0] } }]]] } })] }),
  'a coordinate off the globe': snapshot({ days: [day(1, { outlooks: { tornado: [['2%', [{ ...polygon(), geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 100], [1, 1], [0, 0]]] } }]]] } })] }),
  'an oversized probability label': snapshot({ days: [day(1, { outlooks: { tornado: [['x'.repeat(40), []]] } })] }),
  'a discussion with an unknown field': snapshot({ days: [day(1, { discussion: { mode: 'diy', validStart: '', validEnd: '', authorEmail: 'a' } })] }),
};
for (const [label, value] of Object.entries(invalidSnapshots)) {
  test(`creation rejects ${label}`, async () => {
    const env = await createEnv();
    assert.equal((await create(env, { displayName: 'A', snapshot: value })).status, 400);
    assert.equal(rowCount(env), 0);
  });
}

test('creation rejects a malformed body', async () => {
  const env = await createEnv();
  for (const body of ['{', '[]', { snapshot: snapshot(), extra: 1 }]) {
    assert.equal((await create(env, body)).status, 400);
  }
});

test('snapshots over the size limit are refused and nothing is stored', async () => {
  const env = await createEnv();
  const discussion = { mode: 'diy', validStart: '', validEnd: '', diyContent: 'x'.repeat(100_000) };
  const days = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => day(number, { discussion }));
  const response = await create(env, shareBody({}, { days }));
  assert.equal(response.status, 413);
  assert.equal(MAX_SHARE_SNAPSHOT_BYTES, 750_000);
  assert.equal(rowCount(env), 0);
});

test('an account keeps at most three active links, and revoking or expiry frees a slot', async () => {
  const env = await createEnv();
  assert.equal(MAX_ACTIVE_SHARE_LINKS, 3);
  const first = await createId(env);
  const second = await createId(env);
  await createId(env);
  const refused = await create(env);
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, 'cap_reached');
  assert.equal((await create(env, shareBody(), { user: OTHER })).status, 201);

  assert.equal((await call(env, `/api/share-links/${first}`, { method: 'DELETE' })).status, 200);
  assert.equal((await create(env)).status, 201);
  expire(env, second);
  assert.equal((await create(env)).status, 201);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_links WHERE id = ?').get(second).count, 0);
});

test('the database enforces the cap when creations race', async () => {
  const env = await createEnv();
  const insert = env.DB.sqlite.prepare(`INSERT INTO share_links (id, user_id, display_name, cycle_date, days_json, snapshot_json, created_at, expires_at)
    VALUES (?, ?, 'n', '2026-10-15', '[1]', '{}', '2026-10-15T00:00:00.000Z', '2026-10-22T00:00:00.000Z')`);
  for (const id of ['a', 'b', 'c']) insert.run(id, USER);
  assert.throws(() => insert.run('d', USER), /share_link_quota_reached/);
  const responses = await Promise.all([create(env, shareBody(), { user: OTHER }), create(env, shareBody(), { user: OTHER }),
    create(env, shareBody(), { user: OTHER }), create(env, shareBody(), { user: OTHER })]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 201, 201, 409]);
});

test('the database quota ignores retained admin-disabled links', async () => {
  const env = await createEnv();
  const now = new Date().toISOString();
  const insert = env.DB.sqlite.prepare(`INSERT INTO share_links (id, user_id, display_name, cycle_date, days_json, snapshot_json, created_at, expires_at)
    VALUES (?, ?, 'n', '2026-10-15', '[1]', '{}', ?, ?)`);
  for (const id of ['a', 'b', 'c']) insert.run(id, USER, now, '2099-10-22T00:00:00.000Z');
  env.DB.sqlite.prepare('UPDATE share_links SET disabled_at = ? WHERE id = ?').run(now, 'a');
  assert.doesNotThrow(() => insert.run('d', USER, now, '2099-10-22T00:00:00.000Z'));
});

test('owners list only their own active links, without snapshot content', async () => {
  const env = await createEnv();
  const kept = await createId(env);
  const expired = await createId(env);
  await createId(env, shareBody(), { user: OTHER });
  expire(env, expired);
  const body = await (await call(env, '/api/share-links')).json();
  assert.deepEqual(body.links.map((link) => link.id), [kept]);
  assert.equal(body.limit, 3);
  assert.deepEqual(Object.keys(body.links[0]).sort(), ['createdAt', 'cycleDate', 'days', 'expiresAt', 'id']);
});

test('only the owner can revoke a link', async () => {
  const env = await createEnv();
  const id = await createId(env);
  assert.equal((await call(env, `/api/share-links/${id}`, { method: 'DELETE', user: OTHER })).status, 404);
  assert.equal((await readShare(env, id)).status, 200);
  assert.equal((await call(env, `/api/share-links/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, `/api/share-links/${id}`, { method: 'DELETE' })).status, 404);
});

test('expired, revoked, unknown and malformed links look the same', async () => {
  const env = await createEnv();
  const expired = await createId(env);
  expire(env, expired);
  const revoked = await createId(env);
  await call(env, `/api/share-links/${revoked}`, { method: 'DELETE' });
  const answers = [];
  for (const id of [expired, revoked, 'B'.repeat(22), 'short', '%E0%A4%A']) {
    const response = await readShare(env, id);
    answers.push(`${response.status} ${response.headers.get('X-Robots-Tag')} ${await response.text()}`);
  }
  assert.equal(new Set(answers).size, 1, answers.join('\n'));
  assert.match(answers[0], /^404 noindex/);
});

test('a report is accepted and stored with its fixed reason', async () => {
  const env = await createEnv();
  const id = await createId(env);
  const response = await call(env, `/api/shares/${id}/report`, { method: 'POST', user: null, body: { reason: 'Inappropriate or abusive shared forecast' } });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { reported: true });
  assert.equal(env.DB.sqlite.prepare('SELECT reason FROM share_link_reports WHERE share_link_id = ?').get(id).reason, 'Inappropriate or abusive shared forecast');
});

test('reports are rate limited', async () => {
  const env = await createEnv({ SHARE_LINK_REPORT_RATE_LIMIT: { limit: async () => ({ success: false }) } });
  const id = await createId(env);
  assert.equal((await call(env, `/api/shares/${id}/report`, { method: 'POST', user: null, body: { reason: 'spam' } })).status, 429);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_link_reports').get().count, 0);
});

test('report route answers 404 when shareLinks is off', async () => {
  const env = await createEnv({ GFC_FLAG_TARGET: 'production' });
  const response = await call(env, `/api/shares/${'A'.repeat(22)}/report`, { method: 'POST', user: null, body: { reason: 'spam' } });
  assert.equal(response.status, 404);
});

test('only an admin can disable a link, and disabled links look unknown', async () => {
  const env = await createEnv({ ADMIN_CLERK_ID_ALLOWLIST: 'admin_user' });
  const id = await createId(env);
  assert.equal((await call(env, '/api/admin/share-links/disable', { method: 'POST', body: { id } })).status, 403);
  assert.equal((await readShare(env, id)).status, 200);
  assert.equal((await call(env, '/api/admin/share-links/disable', { method: 'POST', user: 'admin_user', body: { id } })).status, 200);
  const disabled = await readShare(env, id);
  const unknown = await readShare(env, 'Z'.repeat(22));
  assert.equal(disabled.status, unknown.status);
  assert.equal(await disabled.text(), await unknown.text());
});

test('admin-disabled links disappear from the owner list and free an active slot', async () => {
  const env = await createEnv({ ADMIN_CLERK_ID_ALLOWLIST: 'admin_user' });
  const disabled = await createId(env);
  const kept = [await createId(env), await createId(env)];
  assert.equal((await create(env)).status, 409);

  assert.equal((await call(env, '/api/admin/share-links/disable', {
    method: 'POST', user: 'admin_user', body: { id: disabled },
  })).status, 200);

  const listed = await (await call(env, '/api/share-links')).json();
  assert.deepEqual(listed.links.map((link) => link.id).sort(), kept.sort());
  assert.equal((await create(env)).status, 201);
  const noLongerAvailable = await readShare(env, disabled);
  const unknown = await readShare(env, 'Z'.repeat(22));
  assert.equal(noLongerAvailable.status, unknown.status);
  assert.equal(await noLongerAvailable.text(), await unknown.text());
});

test('admin disable rejects request bodies over the small JSON limit', async () => {
  const env = await createEnv({ ADMIN_CLERK_ID_ALLOWLIST: 'admin_user' });
  const id = await createId(env);
  const body = JSON.stringify({ id, ignored: 'x'.repeat(8 * 1024) });
  const response = await call(env, '/api/admin/share-links/disable', { method: 'POST', user: 'admin_user', body });
  assert.equal(response.status, 413);
});

test('purging expired links also removes their reports and keeps live links', async () => {
  const env = await createEnv();
  const expired = await createId(env);
  const live = await createId(env);
  for (const id of [expired, live]) env.DB.sqlite.prepare('INSERT INTO share_link_reports (share_link_id, reason, created_at) VALUES (?, ?, ?)').run(id, 'spam', new Date().toISOString());
  expire(env, expired);
  await purgeExpiredShareLinks(env.DB);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_links WHERE id = ?').get(expired).count, 0);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_link_reports WHERE share_link_id = ?').get(expired).count, 0);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_links WHERE id = ?').get(live).count, 1);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_link_reports WHERE share_link_id = ?').get(live).count, 1);
});

test('creation is rate limited per user and reads per client address', async () => {
  const keys = [];
  const refuse = { limit: async ({ key }) => { keys.push(key); return { success: false }; } };
  const env = await createEnv({ SHARE_LINK_CREATE_RATE_LIMIT: refuse, SHARE_LINK_READ_RATE_LIMIT: refuse });
  assert.equal((await create(env)).status, 429);
  assert.equal((await readShare(env, 'B'.repeat(22))).status, 429);
  assert.deepEqual(keys, [USER, 'unknown-client']);
  assert.equal(rowCount(env), 0);
});

test('the write freeze keeps links readable and refuses changes', async () => {
  const env = await createEnv();
  const id = await createId(env);
  env.GFC_WRITE_FREEZE = 'true';
  assert.equal((await readShare(env, id)).status, 200);
  assert.equal((await create(env)).status, 503);
  assert.equal((await call(env, `/api/share-links/${id}`, { method: 'DELETE' })).status, 503);
});

test('deleting an account deletes its links, even while the feature is off', async () => {
  const env = await createEnv();
  const mine = await createId(env);
  const theirs = await createId(env, shareBody(), { user: OTHER });
  env.GFC_FLAG_TARGET = 'production';
  await __test.deleteBetaUserData(USER, env);
  env.GFC_FLAG_TARGET = 'local';
  assert.equal((await readShare(env, mine)).status, 404);
  assert.equal((await readShare(env, theirs)).status, 200);
});
test('shares a whole Mesoscale product without draft context or Severe days', async () => {
  const env = await createEnv();
  const area = { title: 'West', hazard: 'Wind', confidence: 0, geometry: polygon().geometry,
    validStart: '2026-10-15T12:00:00Z', validEnd: '2026-10-15T18:00:00Z' };
  const product = { schemaVersion: 1, workspaceId: 'mesoscale', areas: [area], discussion: 'Gusts' };
  assert.equal(parseShareRequest({ displayName: 'A', snapshot: product }, false), null);
  for (const invalid of [{ modelContext: {} }, { days: [] }, { areas: [{ ...area, confidence: 101 }] },
    { areas: [{ ...area, geometry: { type: 'Polygon', coordinates: [] } }] }]) {
    assert.equal((await create(env, { snapshot: { ...product, ...invalid } })).status, 400);
  }
  const id = await createId(env, { snapshot: product });
  assert.deepEqual((await (await readShare(env, id)).json()).share.snapshot, product);
  assert.deepEqual((await (await call(env, '/api/share-links')).json()).links[0].days, []);
});

test('deleting an account removes reports filed by that account', async () => {
  const env = await createEnv();
  const id = await createId(env, shareBody(), { user: OTHER });
  env.DB.sqlite.prepare('INSERT INTO share_link_reports (share_link_id, reporter_user_id, reason, created_at) VALUES (?, ?, ?, ?)').run(id, USER, 'spam', new Date().toISOString());
  await __test.deleteBetaUserData(USER, env);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_link_reports WHERE reporter_user_id = ?').get(USER).count, 0);
});

test('a write freeze blocks reports but allows public reads', async () => {
  const env = await createEnv();
  const id = await createId(env);
  env.GFC_WRITE_FREEZE = 'true';
  const path = `/api/shares/${id}`;
  assert.equal((await call(env, path, { user: null })).status, 200);
  const response = await call(env, path + '/report', { method: 'POST', user: null, body: { reason: 'spam' } });
  assert.equal(response.status, 503);
  const request = new Request(ORIGIN + path + '/report', { method: 'POST', body: JSON.stringify({ reason: 'spam' }) });
  const direct = await handlePublicShareLinkRequest(request, env, path + '/report');
  assert.equal(direct.status, 503);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM share_link_reports').get().count, 0);
});

test('report reasons allow 1000 Unicode code points', async () => {
  const env = await createEnv();
  const id = await createId(env);
  const send = (reason) => call(env, `/api/shares/${id}/report`, { method: 'POST', user: null, body: { reason } });
  const reason = String.fromCodePoint(0x1f327).repeat(1000);
  assert.equal((await send(reason)).status, 202);
  assert.equal((await send(reason + 'x')).status, 400);
});
