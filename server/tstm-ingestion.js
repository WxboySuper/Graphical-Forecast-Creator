/**
 * Auto-TSTM ingestion boundary: this module validates and stores generated
 * weather guidance before it is served through the hosted API. It owns input
 * normalization, cache/persistence coordination, and ingestion errors while
 * request authentication and response shaping remain in route modules.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const fsPromises = fs.promises;

const { getServerTarget } = require('./lib/serverTarget');

const DEFAULT_INGESTION_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_BUFFER_HOURS = 2;
const DEFAULT_EXPIRATION_HOURS = 6;
const SUPPORTED_DAYS = [1, 2];
const VALID_PERIODS = ['full', '4hr', '1hr'];
const memoryCache = new Map();

/** Extracts status-relevant metadata fields from a parsed cache payload. */
const extractCacheMetadata = (data) => ({
  run: data?.run,
  ingestedAt: data?.ingestedAt,
  effectiveEnd: data?.effectiveEnd,
});

/** Returns true when the period string is a known SPC thunder period. */
const isValidPeriod = (period) => VALID_PERIODS.includes(period);

/** Returns the cache root directory for the given deployment target. */
const cacheDir = (target, env = process.env) =>
  path.join(env.TSTM_CACHE_DIR || path.join(__dirname, 'cache', 'tstm'), target);

/** Returns the cache file path for a specific day and period. */
const cacheFilePath = (target, day, period, env = process.env) =>
  path.join(cacheDir(target, env), `day${day}`, `${period}.json`);

/** Returns true when a memory-cached entry matches the file's current mtime and size. */
const isMemoryCacheMatch = (cached, stats) => {
  if (!cached) return false;
  if (cached.mtimeMs !== stats.mtimeMs) return false;
  return cached.size === stats.size;
};

/** Evicts a failed cache path from memory and maps ENOENT to miss, others to corrupt. */
const classifyReadError = (filePath, error) => {
  memoryCache.delete(filePath);
  return { state: error?.code === 'ENOENT' ? 'miss' : 'corrupt' };
};

/** Reads, parses, and caches a TSTM file from disk for the given stat snapshot. */
const loadCacheFromDisk = async (filePath, stats) => {
  let raw;
  try {
    raw = await fsPromises.readFile(filePath, 'utf8');
  } catch (error) {
    return classifyReadError(filePath, error);
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    memoryCache.delete(filePath);
    return { state: 'corrupt' };
  }

  const metadata = extractCacheMetadata(data);
  memoryCache.set(filePath, {
    mtimeMs: stats.mtimeMs,
    size: stats.size,
    data,
    metadata,
  });

  return {
    state: 'hit',
    data,
    metadata,
  };
};

/** Reads cache and reports miss, corrupt, or hit without exposing internal paths. */
const readCacheState = async (target, day, period, env = process.env) => {
  if (!isValidPeriod(period)) {
    return { state: 'miss' };
  }

  const filePath = cacheFilePath(target, day, period, env);
  let stats;
  try {
    stats = await fsPromises.stat(filePath);
  } catch (error) {
    return classifyReadError(filePath, error);
  }

  const cached = memoryCache.get(filePath);
  if (isMemoryCacheMatch(cached, stats)) {
    return {
      state: 'hit',
      data: cached.data,
      metadata: cached.metadata,
    };
  }

  return loadCacheFromDisk(filePath, stats);
};

/** Reads cached TSTM data for a target/day/period. Returns null on any error. */
const readCache = async (target, day, period, env = process.env) => {
  const entry = await readCacheState(target, day, period, env);
  return entry.state === 'hit' ? entry.data : null;
};

/** Atomically writes TSTM data to the cache (write-to-temp, then rename). */
const writeCache = async ({ target, day, period, data, env = process.env }) => {
  const filePath = cacheFilePath(target, day, period, env);
  await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fsPromises.writeFile(tmpPath, JSON.stringify(data), 'utf8');
    await fsPromises.rename(tmpPath, filePath);
    const stats = await fsPromises.stat(filePath);
    memoryCache.set(filePath, {
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      data,
      metadata: extractCacheMetadata(data),
    });
  } catch (error) {
    memoryCache.delete(filePath);
    try {
      await fsPromises.unlink(tmpPath);
    } catch {
      // Ignore cleanup failures when temp file was never created or already moved.
    }
    throw error;
  }
};

/** Removes a cache entry. Used only for explicit invalidation. */
const deleteCache = async (target, day, period, env = process.env) => {
  const filePath = cacheFilePath(target, day, period, env);
  memoryCache.delete(filePath);
  try {
    await fsPromises.unlink(filePath);
  } catch {
    // Ignore — file may not exist.
  }
};

/** Returns true when the cached data's valid window has expired. */
const isCacheExpired = (data, now = Date.now(), expirationHours = DEFAULT_EXPIRATION_HOURS) => {
  if (!data?.effectiveEnd) return true;
  try {
    const effectiveEndMs = new Date(data.effectiveEnd).getTime();
    if (!Number.isFinite(effectiveEndMs)) return true;
    return now > effectiveEndMs + expirationHours * 3600_000;
  } catch {
    return true;
  }
};

/** Returns the value when it is a plain object, or null when it is absent or not one. */
const asPlainObject = (value) => {
  if (!value) return null;
  if (typeof value !== 'object') return null;
  if (Array.isArray(value)) return null;
  return value;
};

/** Returns true when completeness positively reports an incomplete run. */
const completenessBlocksRun = (completeness) => {
  if (!completeness) return false;
  if (completeness.complete === false) return true;
  if (!Array.isArray(completeness.missingHours)) return false;
  return completeness.missingHours.length > 0;
};

/** Returns the SPC period recorded in the generator sources, or null when absent. */
const sourcePeriod = (result) => {
  const sources = asPlainObject(result.sources);
  if (!sources) return null;
  const calibrated = asPlainObject(sources.calibratedThunder);
  if (!calibrated) return null;
  if (typeof calibrated.period !== 'string') return null;
  return calibrated.period;
};

/**
 * Returns true when completeness proves a thunder-free run covered every checked hour.
 * Only a full-period run covers the whole valid window, so a clear 4hr or 1hr fallback
 * (which checked only the final hours) cannot prove a thunder-free day.
 */
const emptyRunIsComplete = (completeness, period) => {
  if (!completeness) return false;
  if (period !== 'full') return false;
  if (completeness.complete !== true) return false;
  if (!Array.isArray(completeness.missingHours)) return false;
  if (completeness.missingHours.length > 0) return false;
  if (!Array.isArray(completeness.checkedHours)) return false;
  return completeness.checkedHours.length > 0;
};

/**
 * Returns true when a generator response indicates the run data is complete and usable.
 * Mirrors ``is_run_complete`` in scripts/tstm/publish.py. An empty feature list counts
 * as complete only when the generator positively reports a complete run that checked
 * at least one hour and missed none, since empty without that proof is indistinguishable
 * from a failed or partial run.
 */
const isRunComplete = (result) => {
  if (!result) return false;
  if (typeof result !== 'object') return false;
  if (!Array.isArray(result.features)) return false;
  const completeness = asPlainObject(result.completeness);
  if (result.features.length > 0) return !completenessBlocksRun(completeness);
  return emptyRunIsComplete(completeness, sourcePeriod(result));
};

/** Floors a date to the most recent REFS cycle hour (00/06/12/18Z). */
const floorToRefsCycle = (date) => {
  const floored = new Date(date);
  floored.setUTCMinutes(0, 0, 0);
  floored.setUTCHours(floored.getUTCHours() - (floored.getUTCHours() % 6));
  return floored;
};

/** Returns the most recent 12Z cycle at or before the given date. */
const latestRefs12zCycle = (date) => {
  const noon = new Date(date);
  noon.setUTCHours(12, 0, 0, 0);
  if (date >= noon) return noon;
  noon.setUTCDate(noon.getUTCDate() - 1);
  return noon;
};

/**
 * Returns the generator ``cycleDate`` for a REFS run: the date of the 12Z that
 * started the convective day containing the run. A convective day runs 12Z to
 * 12Z, so 00Z and 06Z runs belong to the previous calendar date's convective
 * day. The generator anchors Day 1's end and Day 2's start on this date, so
 * passing the run's own UTC date would roll Day 1 to tomorrow before noon UTC.
 * Mirrors ``cycle_date_for_run`` in scripts/tstm/publish.py.
 */
const cycleDateForRun = (run) => {
  const moment = new Date(run);
  if (moment.getUTCHours() < 12) moment.setUTCDate(moment.getUTCDate() - 1);
  return moment.toISOString().slice(0, 10);
};

/**
 * Resolves the REFS run timestamps to check for Day 1 and Day 2 based on
 * the current UTC time minus a buffer for SPC posting delay.
 *
 * REFS cycles run every 6 hours (00/06/12/18Z), so Day 1 always uses the
 * latest cycle whose posting buffer has elapsed.  Day 2 keeps the preserved
 * 12Z anchor: its window is 12Z-to-12Z, and the 12Z cycle on the forecast
 * cycle date is the run the generator derives by default.
 */
const resolveRuns = (utcNow, bufferHours) => {
  const availableFrom = new Date(utcNow.getTime() - bufferHours * 3600_000);
  return {
    day1Run: `${floorToRefsCycle(availableFrom).toISOString().slice(0, 19)}Z`,
    day2Run: `${latestRefs12zCycle(availableFrom).toISOString().slice(0, 19)}Z`,
  };
};

/**
 * Computes candidate ingestion targets based on the current time.
 *
 * REFS runs at 00/06/12/18Z.  SPC posts calibrated thunder in batches from
 * about 2 hours after model init, with late-forecast-hour ``full`` frames
 * taking up to about 4 hours (observed live 2026-12-14).  The buffer sets
 * the first attempt; the ingestion loop retries every poll interval, so a
 * run first attempted at +2h is overwritten by the ``full`` period once it
 * posts.  The generator falls back to the previous 6-hourly cycle when the
 * latest run is still incomplete.
 *
 * Returns an array of { day, period, run } objects to check.
 */
const computeCandidateRuns = (now, bufferHours = DEFAULT_BUFFER_HOURS) => {
  const { day1Run, day2Run } = resolveRuns(new Date(now), bufferHours);
  const candidates = [];

  if (day1Run) candidates.push({ day: 1, period: 'full', run: day1Run });
  if (day2Run) candidates.push({ day: 2, period: 'full', run: day2Run });

  return candidates;
};

/** Builds the cache entry from a successful generator result. */
const buildCacheData = (result, day, period) => ({
  run: result.run,
  day,
  period,
  features: result.features,
  effectiveStart: result.effectiveStart,
  effectiveEnd: result.effectiveEnd,
  forecastHours: Array.isArray(result.forecastHours) ? result.forecastHours : [],
  warnings: Array.isArray(result.warnings) ? result.warnings : [],
  thresholds: result.thresholds,
  sources: result.sources && typeof result.sources === 'object' ? result.sources : {},
  generatedAt: result.generatedAt,
  ingestedAt: new Date().toISOString(),
  complete: true,
  domain: result.domain || 'conus',
});

/** Summarizes cache availability for each supported day and period. */
const getTstmCacheHealth = async (target, env = process.env, now = Date.now()) => {
  const pairs = SUPPORTED_DAYS.flatMap((day) =>
    VALID_PERIODS.map((period) => ({ day, period }))
  );
  const entries = await Promise.all(
    pairs.map(async ({ day, period }) => ({
      day,
      period,
      entry: await readCacheState(target, day, period, env),
    }))
  );

  const cache = {};
  for (const day of SUPPORTED_DAYS) {
    cache[`day${day}`] = {};
  }

  for (const { day, period, entry } of entries) {
    const dayKey = `day${day}`;
    if (entry.state === 'miss') {
      cache[dayKey][period] = {
        available: false,
        reason: 'cache_miss',
      };
      continue;
    }

    if (entry.state === 'corrupt') {
      cache[dayKey][period] = {
        available: false,
        reason: 'cache_corrupt',
      };
      continue;
    }

    const metadata = entry.metadata || extractCacheMetadata(entry.data);
    if (isCacheExpired(metadata, now)) {
      cache[dayKey][period] = {
        available: false,
        stale: true,
        reason: 'cache_stale',
        run: metadata.run,
        ingestedAt: metadata.ingestedAt,
        effectiveEnd: metadata.effectiveEnd,
      };
      continue;
    }

    cache[dayKey][period] = {
      available: true,
      stale: false,
      run: metadata.run,
      ingestedAt: metadata.ingestedAt,
      effectiveEnd: metadata.effectiveEnd,
    };
  }

  return {
    ingestionEnabled: env.TSTM_INGESTION_ENABLED === 'true',
    cache,
  };
};

/**
 * Runs a single ingestion cycle: checks each candidate run, spawns the
 * generator, and only writes to cache when data is confirmed complete.
 */
const runIngestionCycle = async (options = {}) => {
  const {
    env = process.env,
    target = getServerTarget(env),
    runGenerator,
    now = Date.now(),
    bufferHours = DEFAULT_BUFFER_HOURS,
    log = console,
  } = options;

  const candidates = computeCandidateRuns(now, bufferHours);

  for (const { day, period, run } of candidates) {
    try {
      const result = await runGenerator({ day, cycleDate: cycleDateForRun(run), cycleRun: run }, { ingestionMode: true });

      if (!isRunComplete(result)) {
        log.info?.(`[tstm-ingest] run ${run} day ${day} not ready, retaining cache`);
        continue;
      }

      await writeCache({ target, day, period, data: buildCacheData(result, day, period), env });
      log.info?.(`[tstm-ingest] run ${run} day ${day} cached (${result.features.length} features)`);
    } catch (err) {
      log.info?.(`[tstm-ingest] run ${run} day ${day} skipped: ${err.message}`);
    }
  }
};

/**
 * Starts the periodic ingestion loop.  Returns a stop function.
 */
const startIngestionLoop = (options = {}) => {
  const {
    env = process.env,
    intervalMs = Number(env.TSTM_INGESTION_INTERVAL_MS) || DEFAULT_INGESTION_INTERVAL_MS,
    runGenerator,
    log = console,
  } = options;

  if (!runGenerator) {
    throw new Error('runGenerator is required to start the ingestion loop');
  }

  let timer = null;
  let running = false;

  /** Runs one ingestion cycle, skipping when a previous tick is still in flight. */
  async function tick() {
    if (running) return;
    running = true;
    try {
      await runIngestionCycle({ env, runGenerator, log });
    } catch (error) {
      log.error?.('[tstm-ingest] ingestion cycle failed; next tick will retry:', error);
    } finally {
      running = false;
    }
  }

  tick();
  timer = setInterval(tick, intervalMs);

  return () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
};

module.exports = {
  buildCacheData,
  cacheDir,
  cacheFilePath,
  computeCandidateRuns,
  cycleDateForRun,
  deleteCache,
  DEFAULT_BUFFER_HOURS,
  DEFAULT_EXPIRATION_HOURS,
  DEFAULT_INGESTION_INTERVAL_MS,
  getTstmCacheHealth,
  isCacheExpired,
  isValidPeriod,
  isRunComplete,
  readCache,
  readCacheState,
  runIngestionCycle,
  startIngestionLoop,
  SUPPORTED_DAYS,
  VALID_PERIODS,
  writeCache,
};
