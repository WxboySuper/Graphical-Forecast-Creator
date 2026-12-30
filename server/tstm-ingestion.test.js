'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  buildCacheData,
  cacheFilePath,
  computeCandidateRuns,
  cycleDateForRun,
  deleteCache,
  getTstmCacheHealth,
  isCacheExpired,
  isRunComplete,
  readCache,
  readCacheState,
  runIngestionCycle,
  startIngestionLoop,
  writeCache,
} = require('./tstm-ingestion');

/** Returns a temporary directory for test cache isolation. */
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tstm-ingest-test-'));

const SAMPLE_CACHE_DATA = {
  run: '2026-06-13T12:00:00Z',
  day: 1,
  period: 'full',
  features: [
    {
      type: 'Feature',
      id: 'refs-tstm-0',
      geometry: { type: 'Polygon', coordinates: [[[-100, 30], [-99, 30], [-99, 31], [-100, 31], [-100, 30]]] },
      properties: { outlookType: 'categorical', probability: 'TSTM' },
    },
  ],
  effectiveStart: '2026-06-13T06:00:00Z',
  effectiveEnd: '2026-06-14T12:00:00Z',
  thresholds: { calibratedThunderCoreProbability: 0.30, calibratedThunderSupportProbability: 0.10 },
  generatedAt: '2026-06-13T14:05:00Z',
  ingestedAt: '2026-06-13T14:05:12Z',
  complete: true,
};

describe('tstm-ingestion', () => {
  describe('isRunComplete', () => {
    it('returns true for a valid response with features', () => {
      assert.equal(isRunComplete(SAMPLE_CACHE_DATA), true);
    });

    it('returns false for null', () => {
      assert.equal(isRunComplete(null), false);
    });

    it('returns false for empty features without completeness proof', () => {
      assert.equal(isRunComplete({ features: [] }), false);
    });

    it('returns false for empty features without full coverage', () => {
      const fullSource = { sources: { calibratedThunder: { period: 'full' } } };
      assert.equal(
        isRunComplete({
          ...fullSource,
          features: [],
          completeness: { complete: true, checkedHours: [1, 24], matchedHours: [1], missingHours: [24] },
        }),
        false
      );
      assert.equal(
        isRunComplete({
          ...fullSource,
          features: [],
          completeness: { complete: true, checkedHours: [], matchedHours: [], missingHours: [] },
        }),
        false
      );
      assert.equal(
        isRunComplete({
          sources: { calibratedThunder: { period: '4hr' } },
          features: [],
          completeness: { complete: true, checkedHours: [21, 24], matchedHours: [21, 24], missingHours: [] },
        }),
        false
      );
    });

    it('returns false when completeness.complete is false', () => {
      assert.equal(
        isRunComplete({ features: [{}], completeness: { complete: false } }),
        false
      );
      assert.equal(
        isRunComplete({
          features: [],
          completeness: { complete: false, checkedHours: [1, 24], matchedHours: [], missingHours: [1, 24] },
        }),
        false
      );
    });

    it('returns true when completeness.complete is true', () => {
      assert.equal(
        isRunComplete({ features: [{}], completeness: { complete: true } }),
        true
      );
      assert.equal(
        isRunComplete({
          sources: { calibratedThunder: { period: 'full' } },
          features: [],
          completeness: { complete: true, checkedHours: [1, 24], matchedHours: [1, 24], missingHours: [] },
        }),
        true
      );
    });

    it('returns false for non-object input', () => {
      assert.equal(isRunComplete('not an object'), false);
      assert.equal(isRunComplete(42), false);
    });
  });

  describe('isCacheExpired', () => {
    it('returns false when effectiveEnd is in the future', () => {
      const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      assert.equal(isCacheExpired({ effectiveEnd: future }), false);
    });

    it('returns true when effectiveEnd is in the past beyond TTL', () => {
      const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      assert.equal(isCacheExpired({ effectiveEnd: past }), true);
    });

    it('returns false when within TTL after effectiveEnd', () => {
      const recentPast = new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString();
      assert.equal(isCacheExpired({ effectiveEnd: recentPast }, Date.now(), 6), false);
    });

    it('returns true when effectiveEnd is missing', () => {
      assert.equal(isCacheExpired({}), true);
    });

    it('returns true for null data', () => {
      assert.equal(isCacheExpired(null), true);
    });

    it('returns true for invalid effectiveEnd date', () => {
      assert.equal(isCacheExpired({ effectiveEnd: 'not-a-date' }), true);
    });
  });

  describe('computeCandidateRuns', () => {
    it('returns day 1 and day 2 after 12Z + buffer', () => {
      // 15:00 UTC on 2026-06-15
      const now = new Date('2026-06-15T15:00:00Z').getTime();
      const candidates = computeCandidateRuns(now, 2);
      assert.equal(candidates.length, 2);
      assert.equal(candidates[0].day, 1);
      assert.equal(candidates[0].run, '2026-06-15T12:00:00Z');
      assert.equal(candidates[1].day, 2);
      assert.equal(candidates[1].run, '2026-06-15T12:00:00Z');
    });

    it('returns day 1 (0Z) and day 2 (prev 12Z) after 0Z + buffer', () => {
      // 05:00 UTC on 2026-06-15
      const now = new Date('2026-06-15T05:00:00Z').getTime();
      const candidates = computeCandidateRuns(now, 2);
      assert.equal(candidates.length, 2);
      assert.equal(candidates[0].day, 1);
      assert.equal(candidates[0].run, '2026-06-15T00:00:00Z');
      assert.equal(candidates[1].day, 2);
      assert.equal(candidates[1].run, '2026-06-14T12:00:00Z');
    });

    it('uses the previous 18Z cycle before the 00Z posting buffer elapses', () => {
      // 00:30 UTC is before 00Z + 2h buffer, so the latest available REFS
      // cycle is the previous day's 18Z; Day 2 stays anchored to 12Z.
      const now = new Date('2026-06-15T00:30:00Z').getTime();
      const candidates = computeCandidateRuns(now, 2);
      assert.equal(candidates.length, 2);
      assert.equal(candidates[0].day, 1);
      assert.equal(candidates[0].run, '2026-06-14T18:00:00Z');
      assert.equal(candidates[1].day, 2);
      assert.equal(candidates[1].run, '2026-06-14T12:00:00Z');
    });

    it('returns day 1 (06Z) and day 2 (prev 12Z) after the 06Z posting buffer', () => {
      // 09:00 UTC on 2026-06-15: 06Z + 2h buffer has elapsed.
      const now = new Date('2026-06-15T09:00:00Z').getTime();
      const candidates = computeCandidateRuns(now, 2);
      assert.equal(candidates.length, 2);
      assert.equal(candidates[0].day, 1);
      assert.equal(candidates[0].run, '2026-06-15T06:00:00Z');
      assert.equal(candidates[1].day, 2);
      assert.equal(candidates[1].run, '2026-06-14T12:00:00Z');
    });

    it('returns day 1 (18Z) and day 2 (today 12Z) after the 18Z posting buffer', () => {
      // 21:00 UTC on 2026-06-15: 18Z + 2h buffer has elapsed.
      const now = new Date('2026-06-15T21:00:00Z').getTime();
      const candidates = computeCandidateRuns(now, 2);
      assert.equal(candidates.length, 2);
      assert.equal(candidates[0].day, 1);
      assert.equal(candidates[0].run, '2026-06-15T18:00:00Z');
      assert.equal(candidates[1].day, 2);
      assert.equal(candidates[1].run, '2026-06-15T12:00:00Z');
    });
  });

  describe('cache read/write', () => {
    let dir;
    beforeEach(() => { dir = tmpDir(); });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('writes and reads a cache file', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });
      const data = await readCache('beta', 1, 'full', env);
      assert.deepEqual(data, SAMPLE_CACHE_DATA);
    });

    it('writes compact JSON without pretty-print indentation', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });
      const raw = fs.readFileSync(cacheFilePath('beta', 1, 'full', env), 'utf8');
      assert.equal(raw, JSON.stringify(SAMPLE_CACHE_DATA));
    });

    it('returns null when reading non-existent cache', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      assert.equal(await readCache('beta', 1, 'full', env), null);
    });

    it('deletes a cache file and evicts the memory cache', async (t) => {
      const env = { TSTM_CACHE_DIR: dir };
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });
      await deleteCache('beta', 1, 'full', env);
      assert.equal(await readCache('beta', 1, 'full', env), null);

      // Re-creating the file externally after deleteCache must read from disk.
      const filePath = cacheFilePath('beta', 1, 'full', env);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const updated = { ...SAMPLE_CACHE_DATA, run: '2026-06-14T06:00:00Z' };
      fs.writeFileSync(filePath, JSON.stringify(updated), 'utf8');

      const readFileSpy = t.mock.method(fs.promises, 'readFile');
      const entry = await readCacheState('beta', 1, 'full', env);
      assert.equal(entry.state, 'hit');
      assert.equal(entry.data.run, '2026-06-14T06:00:00Z');
      assert.equal(readFileSpy.mock.callCount(), 1);
    });

    it('delete is idempotent for missing files', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      await deleteCache('beta', 1, 'full', env);
    });

    it('keeps beta and production cache independent', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });
      const prodData = { ...SAMPLE_CACHE_DATA, run: '2026-06-14T00:00:00Z' };
      await writeCache({ target: 'production', day: 1, period: 'full', data: prodData, env });
      assert.equal((await readCache('beta', 1, 'full', env)).run, '2026-06-13T12:00:00Z');
      assert.equal((await readCache('production', 1, 'full', env)).run, '2026-06-14T00:00:00Z');
    });

    it('reuses the in-memory cache when mtimeMs matches and invalidates when mtimeMs changes', async (t) => {
      const env = { TSTM_CACHE_DIR: dir };
      const filePath = cacheFilePath('beta', 1, 'full', env);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(SAMPLE_CACHE_DATA), 'utf8');

      const readFileSpy = t.mock.method(fs.promises, 'readFile');

      const first = await readCacheState('beta', 1, 'full', env);
      const second = await readCacheState('beta', 1, 'full', env);
      const health = await getTstmCacheHealth('beta', env, new Date('2026-06-13T15:00:00Z').getTime());

      assert.equal(first.state, 'hit');
      assert.equal(second.state, 'hit');
      assert.strictEqual(first.data, second.data);
      assert.equal(health.cache.day1.full.available, true);
      assert.equal(readFileSpy.mock.callCount(), 1);

      // Update file on disk and bump mtime so mtimeMs changes deterministically.
      const updated = { ...SAMPLE_CACHE_DATA, run: '2026-06-14T12:00:00Z' };
      fs.writeFileSync(filePath, JSON.stringify(updated), 'utf8');
      const futureTime = new Date(Date.now() + 5000);
      fs.utimesSync(filePath, futureTime, futureTime);

      const third = await readCacheState('beta', 1, 'full', env);
      assert.equal(third.state, 'hit');
      assert.equal(third.data.run, '2026-06-14T12:00:00Z');
      assert.equal(readFileSpy.mock.callCount(), 2);
    });

    it('evicts stale memory cache entries on external deletion or corruption without caching corrupt payloads', async (t) => {
      const env = { TSTM_CACHE_DIR: dir };
      const filePath = cacheFilePath('beta', 1, 'full', env);
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });

      // External deletion -> miss
      fs.unlinkSync(filePath);
      assert.deepEqual(await readCacheState('beta', 1, 'full', env), { state: 'miss' });

      // Corrupt replacement -> corrupt and not cached in memory
      fs.writeFileSync(filePath, '{corrupt', 'utf8');
      const readFileSpy = t.mock.method(fs.promises, 'readFile');
      assert.deepEqual(await readCacheState('beta', 1, 'full', env), { state: 'corrupt' });
      assert.deepEqual(await readCacheState('beta', 1, 'full', env), { state: 'corrupt' });
      assert.equal(readFileSpy.mock.callCount(), 2);
    });

    it('handles repeated reads of a 4 MiB payload from memory without blocking disk I/O', async (t) => {
      const env = { TSTM_CACHE_DIR: dir };
      const coords = Array.from({ length: 50 }, (_, i) => [-100 + i * 0.01, 30 + (i % 5) * 0.01]);
      coords.push(coords[0]);
      const largeFeatures = Array.from({ length: 4700 }, (_, i) => ({
        type: 'Feature',
        id: `refs-tstm-${i}`,
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { outlookType: 'categorical', probability: 'TSTM', idx: i },
      }));
      const largePayload = {
        ...SAMPLE_CACHE_DATA,
        effectiveEnd: '2099-01-01T00:00:00Z',
        features: largeFeatures,
      };
      assert.ok(Buffer.byteLength(JSON.stringify(largePayload)) >= 3.5 * 1024 * 1024);

      await writeCache({ target: 'beta', day: 1, period: 'full', data: largePayload, env });

      const readFileSpy = t.mock.method(fs.promises, 'readFile');
      const results = await Promise.all(
        Array.from({ length: 10 }, () => getTstmCacheHealth('beta', env))
      );

      for (const health of results) {
        assert.equal(health.cache.day1.full.available, true);
        assert.equal(health.cache.day1.full.run, largePayload.run);
      }
      // writeCache populated the memory cache, so none of the concurrent status reads hit disk.
      assert.equal(readFileSpy.mock.callCount(), 0);
    });
  });

  describe('runIngestionCycle', () => {
    let dir;
    let env;
    beforeEach(() => {
      dir = tmpDir();
      env = { TSTM_CACHE_DIR: dir, TSTM_INGESTION_INTERVAL_MS: '60000' };
    });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    const runCycle = (runGenerator, now = '2026-06-15T15:00:00Z') =>
      runIngestionCycle({ env, target: 'beta', runGenerator, now: new Date(now).getTime() });

    it('writes cache when generator returns complete data, including a thunder-free run', async () => {
      const completeness = { complete: true, checkedHours: [1, 24], matchedHours: [1, 24], missingHours: [] };
      const cases = [
        { features: SAMPLE_CACHE_DATA.features, expectedCount: 1 },
        { features: [], expectedCount: 0 },
      ];

      for (const { features, expectedCount } of cases) {
        const sources = { calibratedThunder: { period: 'full' } };
        const runGenerator = async () => ({ ...SAMPLE_CACHE_DATA, sources, features, completeness });

        await runCycle(runGenerator);

        const cached = await readCache('beta', 1, 'full', env);
        assert.ok(cached);
        assert.equal(cached.complete, true);
        assert.equal(cached.features.length, expectedCount);
      }
    });

    it('anchors cycleDate on the convective day containing the run', () => {
      // A convective day runs 12Z to 12Z: 00Z and 06Z runs belong to the previous
      // calendar date, 12Z and 18Z runs to their own date. Passing the run's UTC
      // date for a 00Z/06Z run would roll Day 1 a day too early.
      assert.equal(cycleDateForRun('2026-06-15T00:00:00Z'), '2026-06-14');
      assert.equal(cycleDateForRun('2026-06-15T06:00:00Z'), '2026-06-14');
      assert.equal(cycleDateForRun('2026-06-15T12:00:00Z'), '2026-06-15');
      assert.equal(cycleDateForRun('2026-06-15T18:00:00Z'), '2026-06-15');
      assert.equal(cycleDateForRun('2026-06-15T11:59:59Z'), '2026-06-14');
    });

    it('sends the previous date as cycleDate for 00Z and 06Z Day 1 runs', async () => {
      const cases = [
        ['2026-06-15T05:00:00Z', '2026-06-15T00:00:00Z'],
        ['2026-06-15T09:00:00Z', '2026-06-15T06:00:00Z'],
      ];

      for (const [now, day1Run] of cases) {
        const payloads = [];
        const runGenerator = async (payload) => {
          payloads.push(payload);
          return { ...SAMPLE_CACHE_DATA, completeness: { complete: true, checkedHours: [1], matchedHours: [1], missingHours: [] } };
        };

        await runCycle(runGenerator, now);

        const byDay = Object.fromEntries(payloads.map((payload) => [payload.day, payload]));
        assert.deepEqual(byDay[1], { day: 1, cycleDate: '2026-06-14', cycleRun: day1Run });
        assert.deepEqual(byDay[2], { day: 2, cycleDate: '2026-06-14', cycleRun: '2026-06-14T12:00:00Z' });
      }
    });

    it('passes full run timestamp as cycleRun to generator', async () => {
      let receivedPayload;
      const runGenerator = async (payload) => {
        receivedPayload = payload;
        return { ...SAMPLE_CACHE_DATA, completeness: { complete: true, checkedHours: [1, 24], matchedHours: [1, 24], missingHours: [] } };
      };

      await runCycle(runGenerator);

      assert.ok(receivedPayload);
      assert.equal(receivedPayload.cycleRun, '2026-06-15T12:00:00Z');
      assert.equal(receivedPayload.cycleDate, '2026-06-15');
    });

    it('retains existing cache when data is not ready', async () => {
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });

      const runGenerator = async () => ({
        features: [],
        completeness: { complete: false, checkedHours: [1, 24], matchedHours: [], missingHours: [1, 24] },
      });

      await runCycle(runGenerator);

      // Cache should still be the original data
      const cached = await readCache('beta', 1, 'full', env);
      assert.ok(cached);
      assert.equal(cached.run, '2026-06-13T12:00:00Z');
    });

    it('retains existing cache when generator throws', async () => {
      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });

      const runGenerator = async () => {
        throw new Error('SPC data unavailable');
      };

      await runCycle(runGenerator);

      const cached = await readCache('beta', 1, 'full', env);
      assert.ok(cached);
      assert.equal(cached.run, '2026-06-13T12:00:00Z');
    });
  });

  describe('startIngestionLoop', () => {
    let dir;
    beforeEach(() => { dir = tmpDir(); });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('throws when runGenerator is missing', () => {
      assert.throws(() => {
        startIngestionLoop({ env: { TSTM_CACHE_DIR: dir } });
      }, /runGenerator is required/);
    });

    it('starts and stops without error', async () => {
      const env = { TSTM_CACHE_DIR: dir, TSTM_INGESTION_INTERVAL_MS: '60000' };
      const logged = [];
      const log = { info(...args) { logged.push(args); }, error(...args) { logged.push(args); } };
      const runGenerator = async () => SAMPLE_CACHE_DATA;
      // Each candidate run logs once, after its cache write finishes. Only the immediate tick runs
      // because the interval is long, so this is the only cycle that can write.
      const expectedLogs = computeCandidateRuns(Date.now()).length;

      const stop = startIngestionLoop({ env, runGenerator, intervalMs: 60000, log });
      assert.equal(typeof stop, 'function');

      stop();

      // stop() does not wait for a cycle already in flight. Wait for its log lines so its
      // writes finish before afterEach removes the folder, which otherwise fails with ENOTEMPTY.
      const deadline = Date.now() + 2000;
      while (logged.length < expectedLogs && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(logged.length >= expectedLogs, `expected ${expectedLogs} cycle log lines, got ${logged.length}`);
    });

    it('logs a rejected cycle and keeps ticking instead of leaving an unhandled rejection', async () => {
      const env = { TSTM_CACHE_DIR: dir, SERVER_TARGET: 'not-a-target' };
      const logged = [];
      const log = { info() {}, error(...args) { logged.push(args); } };

      const stop = startIngestionLoop({
        env,
        runGenerator: async () => SAMPLE_CACHE_DATA,
        intervalMs: 20,
        log,
      });

      try {
        const deadline = Date.now() + 2000;
        while (logged.length < 2 && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      } finally {
        stop();
      }

      assert.ok(logged.length >= 2, `expected repeated cycle failures to be logged, saw ${logged.length}`);
      assert.match(String(logged[0][0]), /ingestion cycle failed/);
      assert.match(String(logged[0][1]?.message), /Invalid SERVER_TARGET/);
    });
  });

  describe('buildCacheData', () => {
    const generatorResult = (overrides = {}) => ({
      run: '2026-06-13T12:00:00Z',
      features: SAMPLE_CACHE_DATA.features,
      effectiveStart: '2026-06-13T06:00:00Z',
      effectiveEnd: '2026-06-14T12:00:00Z',
      thresholds: SAMPLE_CACHE_DATA.thresholds,
      generatedAt: '2026-06-13T14:05:00Z',
      ...overrides,
    });

    it('persists forecastHours and warnings for client parsing', () => {
      const cached = buildCacheData(
        generatorResult({ forecastHours: [12, 24], warnings: ['sample warning'] }),
        1,
        'full'
      );

      assert.deepEqual(cached.forecastHours, [12, 24]);
      assert.deepEqual(cached.warnings, ['sample warning']);
    });

    it('persists source metadata for preview display', () => {
      const sources = {
        calibratedThunder: {
          product: 'spc_refsct_full',
          run: '2026-06-13T12:00:00Z',
          period: 'full',
        },
      };
      const cached = buildCacheData(
        generatorResult({ forecastHours: [24], warnings: [], sources }),
        1,
        'full'
      );

      assert.deepEqual(cached.sources, sources);
    });

    it('defaults sources to an empty object when generator output omits them', () => {
      const cached = buildCacheData(generatorResult({ forecastHours: [24], warnings: [] }), 1, 'full');

      assert.deepEqual(cached.sources, {});
    });
  });

  describe('getTstmCacheHealth', () => {
    let dir;
    beforeEach(() => { dir = tmpDir(); });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('distinguishes available, stale, and missing cache entries', async () => {
      const env = { TSTM_CACHE_DIR: dir, TSTM_INGESTION_ENABLED: 'true' };
      await writeCache({
        target: 'beta',
        day: 1,
        period: 'full',
        data: {
          ...SAMPLE_CACHE_DATA,
          effectiveEnd: '2099-01-01T00:00:00Z',
        },
        env,
      });
      await writeCache({
        target: 'beta',
        day: 2,
        period: 'full',
        data: {
          ...SAMPLE_CACHE_DATA,
          day: 2,
          effectiveEnd: '2020-01-01T00:00:00Z',
        },
        env,
      });

      const health = await getTstmCacheHealth('beta', env);
      assert.equal(health.ingestionEnabled, true);
      assert.equal(health.cache.day1.full.available, true);
      assert.equal(health.cache.day2.full.reason, 'cache_stale');
      assert.equal(health.cache.day2.full.effectiveEnd, '2020-01-01T00:00:00Z');
      assert.equal(health.cache.day1['4hr'].reason, 'cache_miss');
    });

    it('reports corrupt cache separately from a true miss', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      const corruptPath = cacheFilePath('beta', 1, 'full', env);
      fs.mkdirSync(path.dirname(corruptPath), { recursive: true });
      fs.writeFileSync(corruptPath, '{not-json', 'utf8');

      const health = await getTstmCacheHealth('beta', env);
      assert.equal(health.cache.day1.full.reason, 'cache_corrupt');
      assert.equal(health.cache.day2.full.reason, 'cache_miss');
    });
  });

  describe('readCacheState', () => {
    let dir;
    beforeEach(() => { dir = tmpDir(); });
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

    it('distinguishes miss, corrupt, and hit states', async () => {
      const env = { TSTM_CACHE_DIR: dir };
      assert.deepEqual(await readCacheState('beta', 1, 'full', env), { state: 'miss' });

      const corruptPath = cacheFilePath('beta', 1, 'full', env);
      fs.mkdirSync(path.dirname(corruptPath), { recursive: true });
      fs.writeFileSync(corruptPath, 'not-json', 'utf8');
      assert.deepEqual(await readCacheState('beta', 1, 'full', env), { state: 'corrupt' });

      await writeCache({ target: 'beta', day: 1, period: 'full', data: SAMPLE_CACHE_DATA, env });
      const hit = await readCacheState('beta', 1, 'full', env);
      assert.equal(hit.state, 'hit');
      assert.equal(hit.data.run, SAMPLE_CACHE_DATA.run);
    });
  });
});
