'use strict';

/**
 * Server TSTM test boundary: this suite verifies the server-side TSTM
 * ingestion and transformation workflow, including stream handling and error
 * reporting, without depending on a running HTTP service.
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const {
  isTstmGenerationEnabled,
  registerTstmIngestion,
  registerTstmRoutes,
  runTstmGenerator,
} = require('./tstm');
const { allTargetsEnabledRouteOptions } = require('./testing/capabilityHarness');

const startServer = (env, routeOptions = {}) => {
  const app = express();
  registerTstmRoutes(app, express, { env, ...routeOptions });
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
};

const createFakeChild = () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => child.emit('close', null);
  return child;
};

const SAMPLE_CACHED_ROUTE = {
  run: '2026-06-13T12:00:00Z',
  day: 1,
  period: 'full',
  features: [{ type: 'Feature', id: 't-0', geometry: { type: 'Polygon', coordinates: [[[-100, 30], [-99, 30], [-99, 31], [-100, 31], [-100, 30]]] }, properties: {} }],
  effectiveStart: '2026-06-13T06:00:00Z',
  effectiveEnd: '2099-01-01T00:00:00Z',
  forecastHours: [24],
  warnings: [],
  ingestedAt: '2026-06-13T14:05:12Z',
  complete: true,
};

const writeDay1FullCache = (tmpDir, data = SAMPLE_CACHED_ROUTE) => {
  const cacheDir = path.join(tmpDir, 'local', 'day1');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, 'full.json'), JSON.stringify(data));
};

const startTstmRoutesServer = (env, routeOptions = {}) => {
  const app = express();
  registerTstmRoutes(app, express, { env, runGenerator: async () => ({}), ...routeOptions });
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
};

const getTstmRouteUrl = (server, routePath, query = '') => {
  const { port } = server.address();
  return `http://127.0.0.1:${port}${routePath}${query}`;
};

/** Fetches a TSTM route and always closes the ephemeral test server. */
const withTstmRouteResponse = async ({
  tmpDir,
  env,
  routeOptions = allTargetsEnabledRouteOptions(),
  cache,
  routePath,
  query = '',
}, runAssertion) => {
  if (cache !== undefined) {
    writeDay1FullCache(tmpDir, cache);
  }
  const server = await startTstmRoutesServer(env, routeOptions);
  try {
    const response = await fetch(getTstmRouteUrl(server, routePath, query));
    await runAssertion(response);
  } finally {
    server.close();
  }
};

/** Exercises one TSTM route and asserts only its HTTP status. */
const assertTstmRouteStatus = (options, expectedStatus) =>
  withTstmRouteResponse(options, async (response) => {
    assert.equal(response.status, expectedStatus);
  });

describe('Auto-TSTM server foundation', () => {
  it('stays disabled unless registry exposure and deployment env are both enabled', () => {
    assert.equal(isTstmGenerationEnabled({}), false);
    assert.equal(isTstmGenerationEnabled({ TSTM_GENERATION_ENABLED: 'false' }), false);
    // Auto-TSTM is registered on every v1.7 release target.
    assert.equal(isTstmGenerationEnabled({ TSTM_GENERATION_ENABLED: 'true' }), true);
    assert.equal(
      isTstmGenerationEnabled({ TSTM_GENERATION_ENABLED: 'true', SERVER_TARGET: 'staging' }),
      true
    );
    assert.equal(
      isTstmGenerationEnabled({ TSTM_GENERATION_ENABLED: 'true' }, allTargetsEnabledRouteOptions()),
      true
    );
  });

  it('never exposes direct generation, even when the capability is enabled', async () => {
    const server = await startServer(
      { TSTM_GENERATION_ENABLED: 'true' },
      allTargetsEnabledRouteOptions()
    );
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/tstm/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ day: 1, cycleDate: '2026-06-13' }),
      });
      assert.equal(response.status, 404);
    } finally {
      server.close();
    }
  });

  it('rejects malformed generator output', async () => {
    const child = createFakeChild();
    const result = runTstmGenerator(
      { day: 1, cycleDate: '2026-06-13' },
      { spawnProcess: () => child }
    );
    child.stdout.end('not json');
    child.emit('close', 0);
    await assert.rejects(result, /TSTM_GENERATOR_INVALID_JSON/);
  });

  it('falls back to the default timeout for invalid or unsupported timer values', async () => {
    for (const timeout of ['not-a-number', '0', '-1', '0.5', '2147483648']) {
      const child = createFakeChild();
      const result = runTstmGenerator(
        { day: 1, cycleDate: '2026-06-13' },
        {
          env: { TSTM_GENERATION_TIMEOUT_MS: timeout },
          killGraceMs: 20,
          spawnProcess: () => child,
        }
      );
      // Wait past the timer's minimum delay so an invalid value cannot win the race.
      await new Promise((r) => setTimeout(r, 10));
      child.stdout.end('{}');
      child.emit('close', 0);
      assert.deepEqual(await result, {});
    }
  });

  /** Runs a timed-out generator whose fake child logs every signal it receives. */
  const runWithSignalLog = async (exitsOn) => {
    const child = createFakeChild();
    const signals = [];
    child.kill = (signal) => {
      signals.push(signal);
      if (exitsOn(signal)) {
        setImmediate(() => child.emit('close', null));
      }
    };
    await assert.rejects(
      runTstmGenerator(
        { day: 1, cycleDate: '2026-06-13' },
        {
          env: { TSTM_GENERATION_TIMEOUT_MS: '1' },
          killGraceMs: 20,
          spawnProcess: () => child,
        }
      ),
      /TSTM_GENERATION_TIMEOUT/
    );
    return signals;
  };

  /** Waits past the SIGKILL grace window so any escalation would have landed. */
  const signalSettle = () => new Promise((r) => setTimeout(r, 80));

  it('terminates a generator that exceeds its timeout without escalating once it exits', async () => {
    const signals = await runWithSignalLog(() => true);
    assert.deepEqual(signals, ['SIGTERM']);

    await signalSettle();
    assert.deepEqual(signals, ['SIGTERM']);
  });

  it('escalates to SIGKILL when a generator ignores SIGTERM past the grace window', async () => {
    const signals = await runWithSignalLog((signal) => signal === 'SIGKILL');
    assert.deepEqual(signals, ['SIGTERM']);

    await signalSettle();
    assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  });

  it('escalates after excessive stdout while ignoring later output in the grace window', async () => {
    const child = createFakeChild();
    const signals = [];
    child.kill = (signal) => signals.push(signal);
    const result = runTstmGenerator(
      { day: 1, cycleDate: '2026-06-13' },
      {
        env: { TSTM_GENERATION_TIMEOUT_MS: '1000' },
        killGraceMs: 20,
        spawnProcess: () => child,
      }
    );

    child.stdout.write('x'.repeat(4 * 1024 * 1024 + 1));
    await assert.rejects(result, /TSTM_GENERATOR_OUTPUT_TOO_LARGE/);
    // Buffering must stop after settlement, so trailing chunks add no memory
    // and no extra SIGTERM; the pending escalation still lands.
    child.stdout.write('more output during the grace window');

    await signalSettle();
    assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  });

  it('passes --ingestion-mode flag when ingestionMode is set', async () => {
    const child = createFakeChild();
    let spawnedArgs;
    runTstmGenerator(
      { day: 1, cycleDate: '2026-06-13' },
      {
        spawnProcess: (_cmd, args) => {
          spawnedArgs = args;
          return child;
        },
        ingestionMode: true,
      }
    );
    child.stdout.end('{}');
    child.emit('close', 0);
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(spawnedArgs.includes('--ingestion-mode'));
  });

  it('uses the configured Python interpreter for the generator', async () => {
    const child = createFakeChild();
    let spawnedCommand;
    const result = runTstmGenerator(
      { day: 1, cycleDate: '2026-06-13' },
      {
        env: { PYTHON_BIN: '/opt/gfc-beta-analytics/.venv/bin/python' },
        spawnProcess: (command) => {
          spawnedCommand = command;
          return child;
        },
      }
    );
    child.stdout.end('{}');
    child.emit('close', 0);
    await result;
    assert.equal(spawnedCommand, '/opt/gfc-beta-analytics/.venv/bin/python');
  });
});

describe('GET /api/tstm/latest', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tstm-latest-test-')); });
  afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('returns cached data when available', async () => {
    await withTstmRouteResponse({
      tmpDir,
      env: { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      cache: SAMPLE_CACHED_ROUTE,
      routePath: '/api/tstm/latest',
      query: '?day=1&period=full',
    }, async (res) => {
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.run, '2026-06-13T12:00:00Z');
      assert.equal(body.features.length, 1);
    });
  });

  it('returns cached source metadata when present', async () => {
    const sources = {
      calibratedThunder: {
        product: 'spc_refsct_full',
        run: '2026-06-13T12:00:00Z',
        period: 'full',
      },
    };
    await withTstmRouteResponse({
      tmpDir,
      env: { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      cache: { ...SAMPLE_CACHED_ROUTE, sources },
      routePath: '/api/tstm/latest',
      query: '?day=1&period=full',
    }, async (res) => {
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body.sources, sources);
    });
  });

  it('returns 404 when no cache exists', async () => {
    await withTstmRouteResponse({
      tmpDir,
      env: { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      routePath: '/api/tstm/latest',
      query: '?day=1',
    }, async (res) => {
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), {
        error: 'No cached TSTM data available.',
        reason: 'cache_miss',
      });
    });
  });

  it('returns 404 when cache file is corrupt', async () => {
    const corruptPath = path.join(tmpDir, 'local', 'day1', 'full.json');
    fs.mkdirSync(path.dirname(corruptPath), { recursive: true });
    fs.writeFileSync(corruptPath, '{not-json', 'utf8');

    await withTstmRouteResponse({
      tmpDir,
      env: { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      routePath: '/api/tstm/latest',
      query: '?day=1&period=full',
    }, async (res) => {
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), {
        error: 'Cached TSTM data is unavailable.',
        reason: 'cache_corrupt',
      });
    });
  });

  it('returns 400 for invalid day parameter', async () => {
    await assertTstmRouteStatus({
      tmpDir,
      env: { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      routePath: '/api/tstm/latest',
      query: '?day=3',
    }, 400);
  });

  it('returns 404 when capability is disabled', async () => {
    await assertTstmRouteStatus({
      tmpDir,
      env: { TSTM_CACHE_DIR: tmpDir },
      cache: SAMPLE_CACHED_ROUTE,
      routeOptions: {},
      routePath: '/api/tstm/latest',
      query: '?day=1',
    }, 404);
  });

  it('returns 404 when cached data has expired', async () => {
    await withTstmRouteResponse({
      tmpDir,
      env: { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      cache: {
        ...SAMPLE_CACHED_ROUTE,
        effectiveEnd: '2026-06-13T12:00:00Z',
      },
      routePath: '/api/tstm/latest',
      query: '?day=1',
    }, async (res) => {
      assert.equal(res.status, 404);
      const body = await res.json();
      assert.equal(body.reason, 'cache_stale');
      assert.ok(body.error.includes('expired'));
    });
  });

  it('rate limits repeated latest requests', async () => {
    const rateLimit = require('express-rate-limit');
    writeDay1FullCache(tmpDir, SAMPLE_CACHED_ROUTE);
    const server = await startTstmRoutesServer(
      { TSTM_GENERATION_ENABLED: 'true', TSTM_CACHE_DIR: tmpDir },
      {
        ...allTargetsEnabledRouteOptions(),
        readRateLimit: rateLimit({
          windowMs: 60 * 1000,
          limit: 1,
          standardHeaders: true,
          legacyHeaders: false,
        }),
      },
    );
    try {
      const url = getTstmRouteUrl(server, '/api/tstm/latest', '?day=1&period=full');
      const first = await fetch(url);
      const second = await fetch(url);
      assert.equal(first.status, 200);
      assert.equal(second.status, 429);
    } finally {
      server.close();
    }
  });
});

describe('registerTstmIngestion', () => {
  it('returns null when capability is not enabled', () => {
    const result = registerTstmIngestion({}, express, {
      env: { TSTM_INGESTION_ENABLED: 'true' },
    });
    assert.equal(result, null);
  });

  it('returns null when TSTM_INGESTION_ENABLED is not set', () => {
    const result = registerTstmIngestion({}, express, {
      env: { TSTM_GENERATION_ENABLED: 'true' },
    });
    assert.equal(result, null);
  });
});

describe('GET /api/tstm/status', () => {
  let tmpDir;
  beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tstm-status-test-')); });
  afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

  it('reports cache miss and available entries without leaking internals', async () => {
    await withTstmRouteResponse({
      tmpDir,
      env: {
        TSTM_GENERATION_ENABLED: 'true',
        TSTM_CACHE_DIR: tmpDir,
        TSTM_INGESTION_ENABLED: 'true',
      },
      cache: SAMPLE_CACHED_ROUTE,
      routePath: '/api/tstm/status',
    }, async (res) => {
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ingestionEnabled, true);
      assert.equal(body.cache.day1.full.available, true);
      assert.equal(body.cache.day2.full.reason, 'cache_miss');
      assert.equal(JSON.stringify(body).includes(tmpDir), false);
    });
  });

  it('returns 404 when capability is disabled without reading cache', async () => {
    await assertTstmRouteStatus({
      tmpDir,
      env: { TSTM_CACHE_DIR: tmpDir },
      cache: SAMPLE_CACHED_ROUTE,
      routeOptions: {},
      routePath: '/api/tstm/status',
    }, 404);
  });

  it('serves concurrent status and latest requests for a 4 MiB payload using cached reads', async (t) => {
    const coords = Array.from({ length: 50 }, (_, i) => [-100 + i * 0.01, 30 + (i % 5) * 0.01]);
    coords.push(coords[0]);
    const largeCache = {
      ...SAMPLE_CACHED_ROUTE,
      features: Array.from({ length: 4700 }, (_, i) => ({
        type: 'Feature',
        id: `t-${i}`,
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { idx: i },
      })),
    };
    writeDay1FullCache(tmpDir, largeCache);

    const server = await startTstmRoutesServer(
      {
        TSTM_GENERATION_ENABLED: 'true',
        TSTM_CACHE_DIR: tmpDir,
        TSTM_INGESTION_ENABLED: 'true',
      },
      {
        ...allTargetsEnabledRouteOptions(),
        readRateLimit: (_req, _res, next) => next(),
      },
    );
    try {
      const readFileSpy = t.mock.method(fs.promises, 'readFile');

      // Warm memory cache with one status request.
      const warmup = await fetch(getTstmRouteUrl(server, '/api/tstm/status'));
      assert.equal(warmup.status, 200);
      assert.equal(readFileSpy.mock.callCount(), 1);

      const [statusResponses, latestResponses] = await Promise.all([
        Promise.all(
          Array.from({ length: 5 }, () => fetch(getTstmRouteUrl(server, '/api/tstm/status')))
        ),
        Promise.all(
          Array.from({ length: 3 }, () => fetch(getTstmRouteUrl(server, '/api/tstm/latest', '?day=1&period=full')))
        ),
      ]);

      for (const res of statusResponses) {
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.cache.day1.full.available, true);
      }
      for (const res of latestResponses) {
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.features.length, 4700);
      }
      // No additional disk reads after warmup because mtimeMs matched.
      assert.equal(readFileSpy.mock.callCount(), 1);
    } finally {
      server.close();
    }
  });
});
