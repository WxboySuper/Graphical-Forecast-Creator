import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createInternalIncident,
  createStatusReport,
  createStatusUpdate,
  LATE_DEGRADED_TITLE,
  MONITOR_DOWN_TITLE,
  MONITOR_RECOVERY_MESSAGE,
  LATE_SUPERSEDED_BY_MONITOR_MESSAGE,
  LATE_SUPERSEDED_BY_OUTAGE_MESSAGE,
  LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE,
  resolveInternalIncident,
} from './tstm-betterstack.mjs';
import { classifyTstmHealth } from './tstm-health-logic.mjs';
import {
  loadOpsState,
  runTrackedOpsStateTeardown,
  runTstmStatusSync,
  saveOpsState,
  tryLoadOpsState,
  TSTM_OPS_STATE_KEY,
} from './tstm-status-sync.mjs';
import worker, { TSTM_STATUS_SYNC_CRON } from './tstm-worker.mjs';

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

const bucketWith = (objects = {}) => {
  const store = new Map(Object.entries(objects));
  const reads = [];
  return {
    reads,
    get: async (key) => {
      reads.push(key);
      if (!store.has(key)) return null;
      const body = typeof store.get(key) === 'string' ? store.get(key) : JSON.stringify(store.get(key));
      return { size: Buffer.byteLength(body), text: async () => body };
    },
    put: async (key, value) => {
      store.set(key, typeof value === 'string' ? value : new TextDecoder().decode(value));
    },
  };
};

const serveHealth = async (bucket) => {
  const original = Date.now;
  Date.now = () => NOW;
  try {
    return await worker.fetch(
      new Request('https://tstm.example.invalid/api/tstm/health'),
      { TSTM_BUCKET: bucket, CORS_ALLOWED_ORIGINS: '' },
      {},
    );
  } finally {
    Date.now = original;
  }
};

test('late-only health returns 200 with a stale marker', async () => {
  const bucket = bucketWith({
    'tstm/v1/day1/full.json': stored(),
    'tstm/v1/day2/full.json': stored({ day: 2, ingestedAt: '2026-06-14T12:00:00Z' }),
  });
  const response = await serveHealth(bucket);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    stale: true,
    late: ['tstm.day2.ingestion_stale'],
  });
});

test('missing data still returns 503', async () => {
  const bucket = bucketWith({ 'tstm/v1/day1/full.json': stored() });
  const response = await serveHealth(bucket);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, failing: ['tstm.day2.cache_miss'] });
});

test('late plus an availability failure still returns 503', async () => {
  const bucket = bucketWith({
    'tstm/v1/day1/full.json': stored({ run: '2026-06-15T00:00:00Z' }),
  });
  const original = Date.now;
  Date.now = () => Date.parse('2026-06-15T09:30:00Z');
  try {
    const response = await worker.fetch(
      new Request('https://tstm.example.invalid/api/tstm/health'),
      { TSTM_BUCKET: bucket, CORS_ALLOWED_ORIGINS: '' },
      {},
    );
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.ok(body.failing.includes('tstm.day1.ingestion_stale'));
    assert.ok(body.failing.includes('tstm.day2.cache_miss'));
  } finally {
    Date.now = original;
  }
});

test('omitted stale on an available entry is not treated as an outage', () => {
  const at = Date.parse('2026-06-15T12:00:00Z');
  const result = classifyTstmHealth([
    [1, { available: true, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
  ], at);
  assert.deepEqual(result.outageFailures, []);
});

test('available entries with omitted stale still flag invalid timestamps', () => {
  const at = Date.parse('2026-06-15T12:00:00Z');
  const result = classifyTstmHealth([
    [1, { available: true, run: 'not-a-date', ingestedAt: '2026-06-15T14:00:00Z' }],
  ], at);
  assert.deepEqual(result.outageFailures, ['tstm.day1.invalid_run']);
  assert.deepEqual(result.lateFailures, []);
});

test('available entries with omitted or non-false stale still detect lateness', () => {
  const at = Date.parse('2026-06-15T10:00:00Z');
  const omitted = classifyTstmHealth([
    [1, { available: true, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
  ], at);
  assert.deepEqual(omitted.outageFailures, []);
  assert.deepEqual(omitted.lateFailures, ['tstm.day1.ingestion_stale']);
  const staleTrue = classifyTstmHealth([
    [1, { available: true, stale: true, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
  ], at);
  assert.deepEqual(staleTrue.outageFailures, []);
  assert.deepEqual(staleTrue.lateFailures, ['tstm.day1.ingestion_stale']);
});

test('expired cache stays an outage, not late-only guidance', () => {
  const at = Date.parse('2026-06-15T10:00:00Z');
  const result = classifyTstmHealth([
    [1, { available: false, stale: true, reason: 'cache_stale', run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
  ], at);
  assert.deepEqual(result.outageFailures, ['tstm.day1.cache_stale']);
  assert.deepEqual(result.lateFailures, []);
});

test('invalid run timestamps are availability failures, not late guidance', () => {
  const at = Date.parse('2026-06-15T12:00:00Z');
  const result = classifyTstmHealth([
    [1, { available: true, stale: false, run: 'not-a-date', ingestedAt: '2026-06-15T14:00:00Z' }],
  ], at);
  assert.deepEqual(result.outageFailures, ['tstm.day1.invalid_run']);
  assert.deepEqual(result.lateFailures, []);
});

test('classifyTstmHealth separates outage and late failures', () => {
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: false, reason: 'unavailable' }],
  ];
  const at = Date.parse('2026-06-15T10:00:00Z');
  const result = classifyTstmHealth(entries, at);
  assert.deepEqual(result.lateFailures, ['tstm.day1.ingestion_stale']);
  assert.deepEqual(result.outageFailures, ['tstm.day2.unavailable']);
  assert.equal(result.lateOnly, false);
});

const OPEN_REPORT_LIST = 'GET https://incidents.betterstack.com/api/v4/status-pages/';

const mockFetch = (handlers) => async (url, init) => {
  const key = `${init?.method ?? 'GET'} ${url}`;
  const matches = handlers.filter(([pattern]) => key === pattern || key.startsWith(`${pattern}?`) || key.startsWith(`${pattern}/`));
  const handler = matches.sort((a, b) => b[0].length - a[0].length)[0];
  // Tests that never seed an open report answer the open-report lookup with an empty list.
  if (!handler && key.startsWith(OPEN_REPORT_LIST) && key.includes('/status-reports?')) {
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }
  if (!handler) throw new Error(`unmocked fetch: ${key}`);
  return handler[1](url, init);
};

const baseEnv = (bucket) => ({
  TSTM_BUCKET: bucket,
  BETTERSTACK_API_TOKEN: 'test-token',
  BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
  BETTERSTACK_TSTM_RESOURCE_ID: 'res-tstm',
  BETTERSTACK_TSTM_MONITOR_ID: 'mon-7',
  BETTERSTACK_REQUESTER_EMAIL: 'owner@example.com',
});

const emptyTrackedOpsState = () => ({
  lateDegradedReportId: null,
  lateInternalIncidentId: null,
  monitorOutageReportId: null,
  trackedMonitorIncidentId: null,
});

test('runTrackedOpsStateTeardown clears tracked Better Stack state without opening new reports', async () => {
  const updates = [];
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async (_url, init) => {
      updates.push(JSON.parse(init.body));
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/down-open/status-updates', async (_url, init) => {
      updates.push(JSON.parse(init.body));
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents/inc-late/resolve', async () => new Response('{}', { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({
      lateDegradedReportId: 'late-open',
      lateInternalIncidentId: 'inc-late',
      monitorOutageReportId: 'down-open',
      trackedMonitorIncidentId: 'mon-old',
    }),
  });
  await runTrackedOpsStateTeardown({ env: baseEnv(bucket), fetchImpl });
  assert.equal(updates.length, 2);
  assert.deepEqual(await loadOpsState(bucket), emptyTrackedOpsState());
});

test('status sync opens degraded and internal incidents once when late-only', async () => {
  const requests = [];
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ data: { id: 'report-late' } }), { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      assert.equal(body.email, true);
      assert.equal(body.team_wait, null);
      return new Response(JSON.stringify({ data: { id: 'inc-late' } }), { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({});
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: Date.parse('2026-06-15T10:00:00Z'), entries, fetchImpl });
  await runTstmStatusSync({ env: baseEnv(bucket), now: Date.parse('2026-06-15T10:05:00Z'), entries, fetchImpl });
  assert.equal(requests.filter((body) => body.report_type === 'manual').length, 1);
  assert.equal(requests.filter((body) => body.summary?.includes('late')).length, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, 'report-late');
  assert.equal(state.lateInternalIncidentId, 'inc-late');
});

test('status sync resolves late incidents when guidance is fresh again', async () => {
  let resolveCount = 0;
  let updateCount = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async (_url, init) => {
      updateCount += 1;
      assert.equal(JSON.parse(init.body).notify_subscribers, false);
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents/late-inc/resolve', async () => {
      resolveCount += 1;
      return new Response('{}', { status: 200 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open', lateInternalIncidentId: 'late-inc' }),
  });
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries, fetchImpl });
  assert.equal(updateCount, 1);
  assert.equal(resolveCount, 1);
});

test('monitor outage creates one public downtime report and adds a recovery update', async () => {
  let reportCreates = 0;
  let updates = 0;
  const incidentList = async () => new Response(JSON.stringify({
    data: [{
      id: 'mi-1',
      attributes: { cause: 'Status 503' },
      relationships: { monitor: { data: { id: 'mon-7' } } },
    }],
  }), { status: 200 });
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/report-down/status-updates', async () => {
      updates += 1;
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async (_url, init) => {
      reportCreates += 1;
      const body = JSON.parse(init.body);
      assert.equal(body.notify_subscribers, false);
      assert.equal(body.affected_resources[0].status, 'downtime');
      return new Response(JSON.stringify({ data: { id: 'report-down' } }), { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', incidentList],
  ]);
  const emptyIncidentList = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/report-down/status-updates', async () => {
      updates += 1;
      return new Response('{}', { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ monitorOutageReportId: 'report-down', trackedMonitorIncidentId: 'mi-1' }),
  });
  const healthyEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: healthyEntries, fetchImpl: emptyIncidentList });
  assert.equal(reportCreates, 0);
  assert.equal(updates, 1);

  const emptyBucket = bucketWith({});
  await runTstmStatusSync({ env: baseEnv(emptyBucket), now: NOW, entries: healthyEntries, fetchImpl });
  assert.equal(reportCreates, 1);
  await runTstmStatusSync({ env: baseEnv(emptyBucket), now: NOW, entries: healthyEntries, fetchImpl });
  assert.equal(reportCreates, 1);
});

test('missing Better Stack token skips sync without throwing', async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args);
  try {
    await runTstmStatusSync({
      env: { TSTM_BUCKET: bucketWith({}) },
      now: NOW,
      entries: [],
      fetchImpl: async () => { throw new Error('should not fetch'); },
    });
    assert.match(errors.join(' '), /BETTERSTACK_API_TOKEN missing/);
  } finally {
    console.error = original;
  }
});

test('subscriber notifications stay off on API-created status content', async () => {
  const bodies = [];
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp/status-reports', async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ data: { id: 'r1' } }), { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp/status-reports/r1/status-updates', async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return new Response('{}', { status: 201 });
    }],
  ]);
  await createStatusReport({
    token: 't', statusPageId: 'sp', resourceId: 'res', title: 't', message: 'm', resourceStatus: 'degraded',
  }, fetchImpl);
  await createStatusUpdate({
    token: 't', statusPageId: 'sp', resourceId: 'res', reportId: 'r1', message: 'm', resourceStatus: 'resolved',
  }, fetchImpl);
  assert.ok(bodies.every((body) => body.notify_subscribers === false));
});

test('internal incidents are created with email enabled', async () => {
  let body;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v8/incidents', async (_url, init) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ data: { id: 'i1' } }), { status: 201 });
    }],
  ]);
  await createInternalIncident({
    token: 't', requesterEmail: 'a@b.com', summary: 's', description: 'd',
  }, fetchImpl);
  assert.equal(body.email, true);
  assert.equal(body.team_wait, null);
  assert.equal(Object.hasOwn(body, 'wait'), false);
  await resolveInternalIncident({ token: 't', incidentId: 'i1' }, mockFetch([
    ['POST https://incidents.betterstack.com/api/v8/incidents/i1/resolve', async () => new Response('{}', { status: 200 })],
  ]));
});

test('wrangler registers TSTM Better Stack sync cron on gfc-beta only', () => {
  const beta = readFileSync(new URL('./wrangler.beta.clerk-d1.jsonc', import.meta.url), 'utf8');
  const tstm = readFileSync(new URL('./wrangler.tstm.jsonc', import.meta.url), 'utf8');
  assert.match(beta, /3,33 \* \* \* \*/);
  assert.doesNotMatch(tstm, /3,33 \* \* \* \*/);
  assert.doesNotMatch(tstm, /"crons"/);
  assert.equal(TSTM_STATUS_SYNC_CRON, '3,33 * * * *');
});

test('publish workflow triggers the status sync after a successful publish', () => {
  const workflow = readFileSync(new URL('../.github/workflows/tstm-ingest.yml', import.meta.url), 'utf8');
  const jobStart = workflow.search(/\r?\n {2}status-sync:\r?\n/);
  assert.ok(jobStart >= 0, 'workflow defines a status-sync job');
  const job = workflow.slice(jobStart + 1);
  assert.match(job, /needs:\s*publish/);
  assert.match(job, /if:\s*\$\{\{\s*always\(\)\s*&&\s*needs\.publish\.result == 'success'\s*\}\}/);
  assert.match(job, /STATUS_SYNC_TRIGGER_URL:\s*\$\{\{\s*secrets\.TSTM_STATUS_SYNC_TRIGGER_URL\s*\}\}/);
  assert.match(job, /OPS_HEARTBEAT_SECRET:\s*\$\{\{\s*secrets\.OPS_HEARTBEAT_SECRET\s*\}\}/);
  assert.match(job, /curl[^\n]*--request POST/);
  assert.match(job, /Authorization: Bearer \$OPS_HEARTBEAT_SECRET/);
  assert.match(job, /"\$STATUS_SYNC_TRIGGER_URL"/);
});

test('ops state round-trips through R2', async () => {
  const bucket = bucketWith({});
  await saveOpsState(bucket, { lateDegradedReportId: 'a', lateInternalIncidentId: 'b' });
  const state = await loadOpsState(bucket);
  assert.deepEqual(state, {
    lateDegradedReportId: 'a',
    lateInternalIncidentId: 'b',
    monitorOutageReportId: null,
    trackedMonitorIncidentId: null,
  });
});

test('ops state read or parse errors abort sync without Better Stack calls', async () => {
  let fetchCalls = 0;
  const bucket = {
    get: async () => { throw new Error('R2 read failed'); },
    put: async () => { throw new Error('should not write state'); },
  };
  await runTstmStatusSync({
    env: baseEnv(bucket),
    now: NOW,
    entries: [[1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }]],
    fetchImpl: async () => { fetchCalls += 1; return new Response('{}'); },
  });
  assert.equal(fetchCalls, 0);
  const corrupt = bucketWith({ [TSTM_OPS_STATE_KEY]: 'not-json' });
  fetchCalls = 0;
  await runTstmStatusSync({
    env: baseEnv(corrupt),
    now: NOW,
    entries: [[1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }]],
    fetchImpl: async () => { fetchCalls += 1; return new Response('{}'); },
  });
  assert.equal(fetchCalls, 0);
  assert.equal((await tryLoadOpsState(corrupt)).ok, false);
});

test('monitor incident list failure does not open a late degraded report while downtime is tracked', async () => {
  let reportCreates = 0;
  const fetchImpl = async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    if (key.startsWith(OPEN_REPORT_LIST) && key.includes('/status-reports?')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (key.startsWith('GET https://incidents.betterstack.com/api/v8/incidents')) {
      throw new Error('incident list exploded');
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports') && init?.method === 'POST' && !key.includes('/status-updates')) {
      reportCreates += 1;
      return new Response(JSON.stringify({ data: { id: 'duplicate-late' } }), { status: 201 });
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v8/incidents') && !key.includes('/resolve')) {
      return new Response(JSON.stringify({ data: { id: 'inc-late' } }), { status: 201 });
    }
    throw new Error(`unmocked fetch: ${key}`);
  };
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }), /incident list exploded/);
  assert.equal(reportCreates, 0);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, null);
  assert.equal(state.monitorOutageReportId, 'down-open');
});

test('incident list failure blocks late-only degraded reporting for that tick', async () => {
  let reportCreates = 0;
  const fetchImpl = async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    if (key.startsWith(OPEN_REPORT_LIST) && key.includes('/status-reports?')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (key.startsWith('GET https://incidents.betterstack.com/api/v8/incidents')) {
      throw new Error('incident list exploded');
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports')) {
      reportCreates += 1;
      return new Response(JSON.stringify({ data: { id: 'degraded-wrong' } }), { status: 201 });
    }
    throw new Error(`unmocked fetch: ${key}`);
  };
  const bucket = bucketWith({});
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }), /incident list exploded/);
  assert.equal(reportCreates, 0);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, null);
});

test('persisted state survives a later Better Stack failure', async () => {
  let reportCreates = 0;
  const fetchImpl = async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    if (key.startsWith(OPEN_REPORT_LIST) && key.includes('/status-reports?')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (key.startsWith('GET https://incidents.betterstack.com/api/v8/incidents')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports') && init?.method === 'POST' && !key.includes('/status-updates')) {
      reportCreates += 1;
      return new Response(JSON.stringify({ data: { id: 'report-late' } }), { status: 201 });
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v8/incidents') && !key.includes('/resolve')) {
      return new Response(JSON.stringify({ errors: ['boom'] }), { status: 500 });
    }
    throw new Error(`unmocked fetch: ${key}`);
  };
  const bucket = bucketWith({});
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }), /internal incident create failed/);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, 'report-late');
  assert.equal(state.lateInternalIncidentId, null);
  let secondReportCreates = 0;
  const fetchImpl2 = async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    if (key.startsWith(OPEN_REPORT_LIST) && key.includes('/status-reports?')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (key.startsWith('GET https://incidents.betterstack.com/api/v8/incidents')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports')) {
      secondReportCreates += 1;
      return new Response(JSON.stringify({ data: { id: 'duplicate' } }), { status: 201 });
    }
    if (key.startsWith('POST https://incidents.betterstack.com/api/v8/incidents') && !key.includes('/resolve')) {
      return new Response(JSON.stringify({ data: { id: 'inc-late' } }), { status: 201 });
    }
    throw new Error(`unmocked fetch: ${key}`);
  };
  await runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:05:00Z'),
    entries: lateEntries,
    fetchImpl: fetchImpl2,
  });
  assert.equal(reportCreates, 1);
  assert.equal(secondReportCreates, 0);
});

test('lateness becoming an outage closes degraded without fresh recovery and keeps internal incident open', async () => {
  let updateBody;
  let resolveCount = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async (_url, init) => {
      updateBody = JSON.parse(init.body);
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents/late-inc/resolve', async () => {
      resolveCount += 1;
      return new Response('{}', { status: 200 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open', lateInternalIncidentId: 'late-inc' }),
  });
  const outageEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: false, reason: 'unavailable' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: outageEntries, fetchImpl });
  assert.ok(updateBody);
  assert.match(updateBody.message, /without a recovery announcement|superseded/);
  assert.ok(!updateBody.message.includes('fresh again'));
  assert.equal(resolveCount, 0);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateInternalIncidentId, 'late-inc');
  assert.equal(state.lateDegradedReportId, null);
});

test('createStatusReport rejects a missing id in the API response', async () => {
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp/status-reports', async () => new Response('{}', { status: 201 })],
  ]);
  await assert.rejects(
    () => createStatusReport({
      token: 't', statusPageId: 'sp', resourceId: 'res', title: 't', message: 'm', resourceStatus: 'degraded',
    }, fetchImpl),
    /returned no id/,
  );
});

test('terminal Better Stack close errors still clear tracked late report id', async () => {
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async () => new Response(JSON.stringify({ errors: ['status report not found'] }), { status: 404 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open', lateInternalIncidentId: null }),
  });
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries, fetchImpl });
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, null);
});

test('422 validation on status update keeps tracked late report id', async () => {
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async () => new Response(JSON.stringify({ errors: ['invalid'] }), { status: 422 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open' }),
  });
  const freshEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: freshEntries, fetchImpl }));
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, 'late-open');
});

test('storage read failure skips late recovery while monitor reconciliation still runs', async () => {
  let monitorRecovery = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/down-open/status-updates', async () => {
      monitorRecovery += 1;
      return new Response('{}', { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open', monitorOutageReportId: 'down-open' }),
  });
  const entries = [
    [1, { available: false, reason: 'unavailable', storageReadError: true }],
    [2, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries, fetchImpl });
  assert.equal(monitorRecovery, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, 'late-open');
  assert.equal(state.monitorOutageReportId, null);
});

test('active monitor outage prevents opening a new degraded report', async () => {
  let downtimeCreates = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async (_url, init) => {
      downtimeCreates += 1;
      assert.equal(JSON.parse(init.body).affected_resources[0].status, 'downtime');
      return new Response(JSON.stringify({ data: { id: 'report-down' } }), { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-late' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({
      data: [{ id: 'mi-9', attributes: { cause: '503' }, relationships: { monitor: { data: { id: 'mon-7' } } } }],
    }), { status: 200 })],
  ]);
  const bucket = bucketWith({});
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: Date.parse('2026-06-15T10:00:00Z'), entries: lateEntries, fetchImpl });
  assert.equal(downtimeCreates, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, null);
  assert.equal(state.monitorOutageReportId, 'report-down');
});

test('sync skips when entries are empty or bucket cannot persist state', async () => {
  let fetchCalls = 0;
  const fetchImpl = async () => { fetchCalls += 1; return new Response('{}'); };
  await runTstmStatusSync({ env: baseEnv(bucketWith({})), now: NOW, entries: [], fetchImpl });
  assert.equal(fetchCalls, 0);
  await runTstmStatusSync({
    env: baseEnv({ get: async () => null }),
    now: NOW,
    entries: [[1, { available: true, stale: false, run: 'x', ingestedAt: 'y' }]],
    fetchImpl,
  });
  assert.equal(fetchCalls, 0);
});

test('runTstmStatusSync reports whether it ran or skipped', async () => {
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
  ];
  const fetchImpl = mockFetch([
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(await runTstmStatusSync({ env: baseEnv(bucketWith({})), now: NOW, entries: [], fetchImpl }), false);
    assert.equal(await runTstmStatusSync({ env: baseEnv({ get: async () => null }), now: NOW, entries, fetchImpl }), false);
    const unreadable = bucketWith({ [TSTM_OPS_STATE_KEY]: 'not-json' });
    assert.equal(await runTstmStatusSync({ env: baseEnv(unreadable), now: NOW, entries, fetchImpl }), false);
    assert.equal(await runTstmStatusSync({ env: baseEnv(bucketWith({})), now: NOW, entries, fetchImpl }), true);
  } finally {
    console.error = originalError;
  }
});

test('runTstmStatusSync rethrows a late-data section failure without skipping monitor sync', async () => {
  let monitorRecovery = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => {
      throw new Error('create failed');
    }],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/down-open/status-updates', async () => {
      monitorRecovery += 1;
      return new Response('{}', { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }));
  assert.equal(monitorRecovery, 1);
});

test('monitor recovery in the same tick keeps an open late degraded report when guidance is still late', async () => {
  let degradedUpdates = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async () => {
      degradedUpdates += 1;
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/down-open/status-updates', async () => new Response('{}', { status: 201 })],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-late' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({
      lateDegradedReportId: 'late-open',
      lateInternalIncidentId: 'inc-late',
      monitorOutageReportId: 'down-open',
    }),
  });
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  });
  assert.equal(degradedUpdates, 0);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, 'late-open');
  assert.equal(state.monitorOutageReportId, null);
});

test('failed ops-state persist resolves the new report so the next sync does not leave duplicate open reports', async () => {
  let putAttempts = 0;
  let rollbackResolves = 0;
  let rollbackBody;
  const openReports = new Set();
  const inner = bucketWith({});
  const bucket = {
    ...inner,
    put: async (key, value) => {
      putAttempts += 1;
      if (putAttempts <= 2) throw new Error('R2 persist failed');
      return inner.put(key, value);
    },
  };
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => {
      openReports.add('report-new');
      return new Response(JSON.stringify({ data: { id: 'report-new' } }), { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/report-new/status-updates', async (_url, init) => {
      rollbackResolves += 1;
      rollbackBody = JSON.parse(init.body);
      openReports.delete('report-new');
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-new' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }));
  assert.ok(putAttempts >= 2);
  assert.equal(rollbackResolves, 1);
  assert.match(rollbackBody.message, /withdrawn/);
  assert.doesNotMatch(rollbackBody.message, /fresh again/);
  assert.equal(openReports.size, 0, 'the rollback closed the report before the sync failed');
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, null);

  let secondReportCreates = 0;
  const fetchImpl2 = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => {
      secondReportCreates += 1;
      openReports.add('report-second');
      return new Response(JSON.stringify({ data: { id: 'report-second' } }), { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-second' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  await runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:05:00Z'),
    entries: lateEntries,
    fetchImpl: fetchImpl2,
  });
  assert.equal(secondReportCreates, 1);
  assert.deepEqual([...openReports], ['report-second']);
});

test('failing internal incident create still closes the degraded report during an outage', async () => {
  let updateBody;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ errors: ['boom'] }), { status: 500 })],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async (_url, init) => {
      updateBody = JSON.parse(init.body);
      return new Response('{}', { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open' }),
  });
  const lateAndOutage = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: false, reason: 'unavailable' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateAndOutage,
    fetchImpl,
  }));
  assert.ok(updateBody);
  assert.equal(updateBody.affected_resources[0].status, 'resolved');
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, null);
  assert.equal(state.lateInternalIncidentId, null);
});

test('failing degraded report close still resolves the internal late incident when fresh', async () => {
  let resolveCalls = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async () => new Response(JSON.stringify({ errors: ['invalid'] }), { status: 422 })],
    ['POST https://incidents.betterstack.com/api/v8/incidents/late-inc/resolve', async () => {
      resolveCalls += 1;
      return new Response('{}', { status: 200 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open', lateInternalIncidentId: 'late-inc' }),
  });
  const freshEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket), now: NOW, entries: freshEntries, fetchImpl,
  }));
  assert.equal(resolveCalls, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateInternalIncidentId, null);
  assert.equal(state.lateDegradedReportId, 'late-open');
});

test('failing close of a late report still opens the downtime report for an active monitor incident', async () => {
  let downtimeCreates = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async () => new Response(JSON.stringify({ errors: ['invalid'] }), { status: 422 })],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async (_url, init) => {
      downtimeCreates += 1;
      assert.equal(JSON.parse(init.body).affected_resources[0].status, 'downtime');
      return new Response(JSON.stringify({ data: { id: 'report-down' } }), { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({
      data: [{ id: 'mi-9', relationships: { monitor: { data: { id: 'mon-7' } } } }],
    }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open' }),
  });
  const freshEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket), now: NOW, entries: freshEntries, fetchImpl,
  }));
  assert.equal(downtimeCreates, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.monitorOutageReportId, 'report-down');
  assert.equal(state.lateDegradedReportId, 'late-open');
});

test('failed monitor recovery does not let late-only guidance open a degraded report while downtime is tracked', async () => {
  let reportCreates = 0;
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/down-open/status-updates', async () => new Response(JSON.stringify({ errors: ['invalid'] }), { status: 422 })],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => {
      reportCreates += 1;
      return new Response(JSON.stringify({ data: { id: 'degraded-wrong' } }), { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-late' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }));
  assert.equal(reportCreates, 0);
  const state = await loadOpsState(bucket);
  assert.equal(state.monitorOutageReportId, 'down-open');
  assert.equal(state.lateDegradedReportId, null);
});

test('createInternalIncident rejects a missing id in the API response', async () => {
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response('{}', { status: 201 })],
  ]);
  await assert.rejects(
    () => createInternalIncident({
      token: 't', requesterEmail: 'a@b.com', summary: 's', description: 'd',
    }, fetchImpl),
    /returned no id/,
  );
});

test('failed persist after downtime report create withdraws the notice instead of announcing recovery', async () => {
  let updateBody;
  const inner = bucketWith({});
  const bucket = {
    ...inner,
    put: async () => { throw new Error('R2 persist failed'); },
  };
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => new Response(JSON.stringify({ data: { id: 'report-down-rollback' } }), { status: 201 })],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/report-down-rollback/status-updates', async (_url, init) => {
      updateBody = JSON.parse(init.body);
      return new Response('{}', { status: 201 });
    }],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({
      data: [{ id: 'mi-9', relationships: { monitor: { data: { id: 'mon-7' } } } }],
      pagination: { page: 1, total_pages: 1 },
    }), { status: 200 })],
  ]);
  const freshEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: freshEntries, fetchImpl }));
  assert.match(updateBody.message, /withdrawn/);
  assert.doesNotMatch(updateBody.message, /responding again|write-up/i);
  const state = await loadOpsState(bucket);
  assert.equal(state.monitorOutageReportId, null);
});

test('internal incident create failure message includes the Better Stack response body', async () => {
  const fetchImpl = mockFetch([
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => new Response(JSON.stringify({ data: { id: 'report-late' } }), { status: 201 })],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ errors: ['An attribute is unknown: wait'] }), { status: 422 })],
  ]);
  const bucket = bucketWith({});
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }), (error) => {
    assert.match(error.message, /HTTP 422/);
    assert.match(error.message, /An attribute is unknown: wait/);
    return true;
  });
});

test('failed persist after internal incident create resolves the new incident', async () => {
  let putAttempts = 0;
  let resolveCalls = 0;
  const inner = bucketWith({});
  const bucket = {
    ...inner,
    put: async (key, value) => {
      putAttempts += 1;
      if (putAttempts >= 2 && putAttempts <= 3) throw new Error('R2 persist failed');
      return inner.put(key, value);
    },
  };
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => new Response(JSON.stringify({ data: { id: 'report-late' } }), { status: 201 })],
    ['POST https://incidents.betterstack.com/api/v8/incidents/inc-rollback/resolve', async () => {
      resolveCalls += 1;
      return new Response('{}', { status: 200 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-rollback' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }));
  assert.equal(putAttempts, 3);
  assert.equal(resolveCalls, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, 'report-late');
  assert.equal(state.lateInternalIncidentId, null);
});

test('a tracked internal incident in the monitor-filtered list does not block monitor reconciliation', async () => {
  let recoveryUpdates = 0;
  let resolveCalls = 0;
  const fetchImpl = mockFetch([
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({
      data: [{ id: 'inc-late', attributes: { cause: 'late guidance' } }],
      pagination: { page: 1, total_pages: 1 },
    }), { status: 200 })],
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/down-open/status-updates', async () => {
      recoveryUpdates += 1;
      return new Response('{}', { status: 201 });
    }],
    ['POST https://incidents.betterstack.com/api/v8/incidents/inc-late/resolve', async () => {
      resolveCalls += 1;
      return new Response('{}', { status: 200 });
    }],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({
      monitorOutageReportId: 'down-open',
      lateInternalIncidentId: 'inc-late',
    }),
  });
  const freshEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: freshEntries, fetchImpl });
  assert.equal(recoveryUpdates, 1);
  assert.equal(resolveCalls, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.monitorOutageReportId, null);
  assert.equal(state.lateInternalIncidentId, null);
});

test('active monitor incident change updates the tracked incident id', async () => {
  const fetchImpl = mockFetch([
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({
      data: [{ id: 'mi-new', relationships: { monitor: { data: { id: 'mon-7' } } } }],
      pagination: { page: 1, total_pages: 1 },
    }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({
      monitorOutageReportId: 'down-open',
      trackedMonitorIncidentId: 'mi-old',
    }),
  });
  const freshEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: freshEntries, fetchImpl });
  const state = await loadOpsState(bucket);
  assert.equal(state.trackedMonitorIncidentId, 'mi-new');
});

test('a generic 404 on a status update is not terminal and keeps the tracked report id', async () => {
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports/late-open/status-updates', async () => new Response(JSON.stringify({ errors: ['Not Found'] }), { status: 404 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({
    [TSTM_OPS_STATE_KEY]: JSON.stringify({ lateDegradedReportId: 'late-open' }),
  });
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries, fetchImpl }));
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, 'late-open');
});

test('status sync fails without persisting an id when Better Stack returns no report id', async () => {
  const fetchImpl = mockFetch([
    ['POST https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports', async () => new Response(JSON.stringify({
      data: { title: 'Auto-TSTM guidance is running late' },
    }), { status: 201 })],
    ['POST https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: { id: 'inc-orphan' } }), { status: 201 })],
    ['GET https://incidents.betterstack.com/api/v8/incidents', async () => new Response(JSON.stringify({ data: [] }), { status: 200 })],
  ]);
  const bucket = bucketWith({});
  const lateEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
  ];
  await assert.rejects(() => runTstmStatusSync({
    env: baseEnv(bucket),
    now: Date.parse('2026-06-15T10:00:00Z'),
    entries: lateEntries,
    fetchImpl,
  }), /returned no id.*Auto-TSTM guidance is running late/);
  const state = await loadOpsState(bucket);
  assert.equal(state.lateDegradedReportId, null);
});

/**
 * Stateful Better Stack fake for reuse tests: open reports and incidents persist across ticks,
 * and `faults` injects the failures these tests care about.
 */
const fakeBetterStack = () => {
  const reports = [];
  const incidents = [];
  const monitorIncidents = [];
  const updateMessages = [];
  const posts = { reports: 0, incidents: 0 };
  const faults = {
    reportNoId: false, incidentNoId: false, listStatus: 0, updateStatus: 0, incidentList: 0, incidentResolve: 0,
  };
  const calls = { statusList: 0, incidentList: 0 };
  let seq = 0;
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const method = init.method ?? 'GET';
    const path = parsed.pathname;
    if (method === 'GET' && path === '/api/v4/status-pages/sp-1/status-reports') {
      calls.statusList += 1;
      if (faults.listStatus) return json({ errors: ['list unavailable'] }, faults.listStatus);
      // Newest first, paged like Better Stack: a bounded window never sees the whole history.
      const perPage = Number(parsed.searchParams.get('per_page') ?? 50);
      const page = Number(parsed.searchParams.get('page') ?? 1);
      const ordered = [...reports].reverse();
      const start = (page - 1) * perPage;
      const rows = ordered.slice(start, start + perPage).map((r) => ({
        id: r.id,
        attributes: {
          title: r.title,
          aggregate_state: r.resolved ? 'resolved' : 'degraded',
          affected_resources: r.resource ? [{ status_page_resource_id: r.resource }] : [],
        },
      }));
      const more = start + perPage < ordered.length;
      return json({ data: rows, pagination: { next_page: more ? page + 1 : null } });
    }
    if (method === 'POST' && path === '/api/v4/status-pages/sp-1/status-reports') {
      posts.reports += 1;
      const body = JSON.parse(init.body);
      const id = `report-${(seq += 1)}`;
      reports.push({ id, title: body.title, resolved: false, resource: body.affected_resources?.[0]?.status_page_resource_id });
      return faults.reportNoId ? json({}, 201) : json({ data: { id } }, 201);
    }
    if (method === 'POST' && path.startsWith('/api/v4/status-pages/sp-1/status-reports/') && path.endsWith('/status-updates')) {
      if (faults.updateStatus) return json({ errors: ['update unavailable'] }, faults.updateStatus);
      const id = path.split('/')[6];
      const report = reports.find((r) => r.id === id);
      if (!report) return json({ errors: ['report not found'] }, 404);
      const update = JSON.parse(init.body);
      updateMessages.push({ reportId: id, message: update.message });
      if (update.affected_resources[0].status === 'resolved') report.resolved = true;
      return json({}, 201);
    }
    if (method === 'GET' && path === '/api/v8/incidents') {
      if (parsed.searchParams.has('monitor_id')) {
        const monitorId = parsed.searchParams.get('monitor_id');
        return json({
          data: monitorIncidents
            .filter((i) => i.monitorId === monitorId)
            .map((i) => ({ id: i.id, attributes: { cause: 'Status 503' }, relationships: { monitor: { data: { id: i.monitorId } } } })),
        });
      }
      calls.incidentList += 1;
      if (faults.incidentList) return json({ errors: ['incident list unavailable'] }, faults.incidentList);
      return json({
        data: incidents.filter((i) => !i.resolved).map((i) => ({ id: i.id, attributes: { name: i.summary } })),
      });
    }
    if (method === 'POST' && path === '/api/v8/incidents') {
      posts.incidents += 1;
      const body = JSON.parse(init.body);
      const id = `inc-${(seq += 1)}`;
      incidents.push({ id, summary: body.summary, resolved: false });
      return faults.incidentNoId ? json({}, 200) : json({ data: { id } }, 201);
    }
    if (method === 'POST' && path.startsWith('/api/v8/incidents/') && path.endsWith('/resolve')) {
      if (faults.incidentResolve) return json({ errors: ['resolve unavailable'] }, faults.incidentResolve);
      const incident = incidents.find((i) => i.id === path.split('/')[4]);
      if (incident) incident.resolved = true;
      return json({}, 200);
    }
    throw new Error(`unmocked fetch: ${method} ${url}`);
  };
  return { fetchImpl, faults, posts, calls, reports, incidents, monitorIncidents, updateMessages };
};

const reuseLateEntries = [
  [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
  [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
];

const reuseHealthyEntries = [
  [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
  [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:00:00Z' }],
];

/** Makes bucket writes fail until `control.crashed` is cleared, the way a crash between POST and persist leaves state. */
const crashingBucket = (initial = {}) => {
  const bucket = bucketWith(initial);
  const realPut = bucket.put;
  const control = { crashed: true };
  bucket.put = async (...args) => {
    if (control.crashed) throw new Error('R2 write lost');
    return realPut(...args);
  };
  return { bucket, control };
};

test('a create response without an id leaves no duplicate: the next tick adopts the open report', async () => {
  const fake = fakeBetterStack();
  fake.faults.reportNoId = true;
  const bucket = bucketWith({});
  const env = baseEnv(bucket);
  await assert.rejects(
    () => runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }),
    /returned no id/,
  );
  assert.equal(fake.posts.reports, 1);
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 1);

  fake.faults.reportNoId = false;
  await runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.posts.reports, 1);
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 1);
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, fake.reports[0].id);
});

test('a missing incident id leaves no duplicate: the next tick adopts the open internal incident', async () => {
  const fake = fakeBetterStack();
  fake.faults.incidentNoId = true;
  const bucket = bucketWith({});
  const env = baseEnv(bucket);
  await assert.rejects(
    () => runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }),
    /returned no id/,
  );
  assert.equal(fake.posts.incidents, 1);

  fake.faults.incidentNoId = false;
  await runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.posts.incidents, 1);
  assert.equal(fake.incidents.filter((i) => !i.resolved).length, 1);
  assert.equal((await loadOpsState(bucket)).lateInternalIncidentId, fake.incidents[0].id);
});

test('crash between a degraded report POST and its state write does not open a second report', async () => {
  const fake = fakeBetterStack();
  const { bucket, control } = crashingBucket({});
  const env = baseEnv(bucket);
  // The crash also takes out the rollback update, so the report stays open in Better Stack.
  fake.faults.updateStatus = 500;
  await assert.rejects(() => runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }));
  assert.equal(fake.posts.reports, 1);
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 1);
  assert.equal((await tryLoadOpsState(bucket)).state.lateDegradedReportId, null);

  control.crashed = false;
  fake.faults.updateStatus = 0;
  await runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.posts.reports, 1);
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 1);
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, fake.reports[0].id);
});

test('crash between a monitor downtime POST and its state write adopts the open downtime report', async () => {
  const fake = fakeBetterStack();
  fake.monitorIncidents.push({ id: 'mi-9', monitorId: 'mon-7' });
  const { bucket, control } = crashingBucket({});
  const env = baseEnv(bucket);
  fake.faults.updateStatus = 500;
  await assert.rejects(() => runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl }));
  assert.equal(fake.posts.reports, 1);

  control.crashed = false;
  fake.faults.updateStatus = 0;
  await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.posts.reports, 1);
  const state = await loadOpsState(bucket);
  assert.equal(state.monitorOutageReportId, fake.reports[0].id);
  assert.equal(state.trackedMonitorIncidentId, 'mi-9');
});

test('an unreadable open-report list fails closed: no report is created while the lookup is unknown', async () => {
  const fake = fakeBetterStack();
  fake.faults.listStatus = 500;
  const bucket = bucketWith({});
  await assert.rejects(() => runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }));
  assert.equal(fake.posts.reports, 0);
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, null);
});

test('a failed state write while adopting an open report leaves that report open', async () => {
  const fake = fakeBetterStack();
  fake.reports.push({ id: 'report-old', title: 'Auto-TSTM guidance is running late', resolved: false });
  const { bucket } = crashingBucket({});
  await assert.rejects(() => runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }));
  assert.equal(fake.posts.reports, 0);
  assert.equal(fake.reports[0].resolved, false);
});

/**
 * Leaves one late item open the way a failed state write and rollback do: the item is created,
 * its close fails, and the crash is cleared for the next tick. Returns the env for that tick.
 */
const orphanLateItemAfterFailedWrite = async (fake, fault) => {
  const { bucket, control } = crashingBucket({});
  const env = baseEnv(bucket);
  fake.faults[fault] = 500;
  await assert.rejects(() => runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }));
  control.crashed = false;
  fake.faults[fault] = 0;
  return env;
};

test('a late report orphaned by a failed state write and rollback is closed by the next healthy tick', async () => {
  const fake = fakeBetterStack();
  const env = await orphanLateItemAfterFailedWrite(fake, 'updateStatus');
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 1);

  await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 0);
  assert.equal(fake.posts.reports, 1);
});

test('a monitor outage report orphaned by a failed state write and rollback closes after recovery', async () => {
  const fake = fakeBetterStack();
  fake.monitorIncidents.push({ id: 'mi-live', monitorId: 'mon-7' });
  const { bucket, control } = crashingBucket({});
  const env = baseEnv(bucket);
  fake.faults.updateStatus = 500;

  await assert.rejects(() => runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl }));
  const orphan = fake.reports.find((report) => report.title === MONITOR_DOWN_TITLE);
  assert.ok(orphan);
  assert.equal(orphan.resolved, false);

  control.crashed = false;
  fake.faults.updateStatus = 0;
  fake.monitorIncidents.length = 0;
  await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });

  assert.equal(fake.reports.find((report) => report.id === orphan.id).resolved, true);
  assert.deepEqual(fake.updateMessages.filter((update) => update.reportId === orphan.id).map((update) => update.message), [MONITOR_RECOVERY_MESSAGE]);
});

test('a healthy tick fetches status reports once to close both kinds of orphan', async () => {
  const fake = fakeBetterStack();
  fake.reports.push(
    { id: 'orphan-late', title: LATE_DEGRADED_TITLE, resolved: false },
    { id: 'orphan-monitor', title: MONITOR_DOWN_TITLE, resolved: false },
  );

  await runTstmStatusSync({
    env: baseEnv(bucketWith({})), now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl,
  });

  assert.equal(fake.calls.statusList, 1);
  assert.equal(fake.reports.every((report) => report.resolved), true);
});

test('an internal incident orphaned by a failed state write and rollback is resolved by the next healthy tick', async () => {
  const fake = fakeBetterStack();
  const env = await orphanLateItemAfterFailedWrite(fake, 'incidentResolve');
  assert.equal(fake.incidents.filter((i) => !i.resolved).length, 1);

  await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.incidents.filter((i) => !i.resolved).length, 0);
  assert.equal(fake.posts.incidents, 1);
});

test('an orphaned late report closes with the monitor-downtime notice when an outage is live during recovery', async () => {
  const fake = fakeBetterStack();
  const env = await orphanLateItemAfterFailedWrite(fake, 'updateStatus');
  const orphanId = fake.reports.find((r) => !r.resolved).id;

  fake.monitorIncidents.push({ id: 'mi-live', monitorId: 'mon-7' });
  await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  const closing = fake.updateMessages.filter((u) => u.reportId === orphanId);
  assert.deepEqual(closing.map((u) => u.message), [LATE_SUPERSEDED_BY_MONITOR_MESSAGE]);
});

test('an orphaned late report closes with the outage notice on an outage-only tick', async () => {
  const fake = fakeBetterStack();
  const env = await orphanLateItemAfterFailedWrite(fake, 'updateStatus');
  const orphanId = fake.reports.find((r) => !r.resolved).id;

  const outageEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:00:00Z' }],
    [2, { available: false, reason: 'unavailable' }],
  ];
  await runTstmStatusSync({ env, now: NOW, entries: outageEntries, fetchImpl: fake.fetchImpl });
  const closing = fake.updateMessages.filter((u) => u.reportId === orphanId);
  assert.deepEqual(closing.map((u) => u.message), [LATE_SUPERSEDED_BY_OUTAGE_MESSAGE]);
  assert.equal(fake.reports.find((r) => r.id === orphanId).resolved, true);
});

test('an orphaned late report closed during late-plus-outage uses the superseded-by-outage notice', async () => {
  const fake = fakeBetterStack();
  const env = await orphanLateItemAfterFailedWrite(fake, 'updateStatus');
  const orphanId = fake.reports.find((r) => !r.resolved).id;

  const lateAndOutageEntries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T01:00:00Z' }],
    [2, { available: false, reason: 'unavailable' }],
  ];
  await runTstmStatusSync({ env, now: NOW, entries: lateAndOutageEntries, fetchImpl: fake.fetchImpl });
  const closing = fake.updateMessages.filter((u) => u.reportId === orphanId);
  assert.deepEqual(closing.map((u) => u.message), [LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE]);
});

test('an orphaned late report already closed in Better Stack is logged and skipped on a healthy tick', async () => {
  const fake = fakeBetterStack();
  const env = await orphanLateItemAfterFailedWrite(fake, 'updateStatus');
  const orphanId = fake.reports.find((r) => !r.resolved).id;
  const fetchImpl = async (url, init = {}) => {
    if (init.method === 'POST' && String(url).endsWith(`/status-reports/${orphanId}/status-updates`)) {
      return new Response(JSON.stringify({ errors: ['report not found'] }), { status: 404 });
    }
    return fake.fetchImpl(url, init);
  };
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => { errors.push(args.join(' ')); };
  try {
    await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl });
  } finally {
    console.error = originalError;
  }
  assert.ok(errors.some((line) => line.includes('[tstm-status] orphaned late degraded report already closed in Better Stack')));
});

test('a healthy tick resolves no orphan while the open-item lookup is failing', async () => {
  const fake = fakeBetterStack();
  const { bucket, control } = crashingBucket({});
  const env = baseEnv(bucket);
  fake.faults.updateStatus = 500;
  fake.faults.incidentResolve = 500;
  await assert.rejects(() => runTstmStatusSync({ env, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl }));

  control.crashed = false;
  fake.faults.updateStatus = 0;
  fake.faults.incidentResolve = 0;
  fake.faults.listStatus = 500;
  fake.faults.incidentList = 500;
  await assert.rejects(() => runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl }));
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 1);
  assert.equal(fake.incidents.filter((i) => !i.resolved).length, 1);

  fake.faults.listStatus = 0;
  fake.faults.incidentList = 0;
  await runTstmStatusSync({ env, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.reports.filter((r) => !r.resolved).length, 0);
  assert.equal(fake.incidents.filter((i) => !i.resolved).length, 0);
});

test('a second deployment on the same team neither adopts nor resolves this deployment internal incident', async () => {
  const fake = fakeBetterStack();
  const bucketA = bucketWith({});
  const bucketB = bucketWith({});
  const envA = baseEnv(bucketA);
  const envB = { ...baseEnv(bucketB), BETTERSTACK_TSTM_MONITOR_ID: 'mon-8', BETTERSTACK_TSTM_RESOURCE_ID: 'res-other' };

  await runTstmStatusSync({ env: envB, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  const incidentB = (await loadOpsState(bucketB)).lateInternalIncidentId;
  await runTstmStatusSync({ env: envA, now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  const incidentA = (await loadOpsState(bucketA)).lateInternalIncidentId;
  assert.equal(fake.posts.incidents, 2);
  assert.notEqual(incidentA, incidentB);

  await runTstmStatusSync({ env: envA, now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  assert.deepEqual(fake.incidents.filter((i) => !i.resolved).map((i) => i.id), [incidentB]);
});

test('a long status-report history keeps an open report inside the window without duplicating it', async () => {
  const fake = fakeBetterStack();
  for (let i = 0; i < 300; i += 1) {
    fake.reports.push({ id: `old-${i}`, title: 'Other report', resolved: true, resource: 'res-tstm' });
  }
  fake.reports.push({ id: 'report-open', title: LATE_DEGRADED_TITLE, resolved: false, resource: 'res-tstm' });
  const bucket = bucketWith({});
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.posts.reports, 0);
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, 'report-open');
});

test('a long status-report history does not block creating a new late report', async () => {
  const fake = fakeBetterStack();
  for (let i = 0; i < 300; i += 1) {
    fake.reports.push({ id: `old-${i}`, title: 'Other report', resolved: true, resource: 'res-tstm' });
  }
  const bucket = bucketWith({});
  await runTstmStatusSync({ env: baseEnv(bucket), now: NOW, entries: reuseLateEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.posts.reports, 1);
  assert.equal((await loadOpsState(bucket)).lateDegradedReportId, fake.reports.at(-1).id);
});

test('a healthy tick looks up late and monitor report orphans without creating anything', async () => {
  const fake = fakeBetterStack();
  await runTstmStatusSync({ env: baseEnv(bucketWith({})), now: NOW, entries: reuseHealthyEntries, fetchImpl: fake.fetchImpl });
  assert.equal(fake.calls.statusList, 1);
  assert.equal(fake.calls.incidentList, 1);
  assert.equal(fake.posts.reports + fake.posts.incidents, 0);
});
