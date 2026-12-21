/**
 * Auto-TSTM generation service: this module builds and validates severe-weather
 * guidance from upstream inputs and configured model providers. It owns
 * generation and normalization policy; HTTP transport, caching, and client UI
 * are handled by their surrounding boundaries.
 */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createServerCapabilityGate, isServerCapabilityEnabled } = require('./lib/featureCapabilities');
const { sendTstmApiError, TSTM_ERROR_REASON } = require('./lib/tstmApiErrors');
const {
  getTstmCacheHealth,
  isCacheExpired,
  isValidPeriod,
  readCacheState,
  startIngestionLoop,
} = require('./tstm-ingestion');

const DEFAULT_TIMEOUT_MS = 480000;
const DEFAULT_KILL_GRACE_MS = 5000;
const MAX_STDERR_LENGTH = 2000;
const MAX_STDOUT_LENGTH = 4 * 1024 * 1024;
const TSTM_CAPABILITY_KEY = 'TSTM_GENERATION_ENABLED';
const TSTM_READ_RATE_LIMIT_MAX = 120;

/** Creates the shared read rate limiter for cached Auto-TSTM GET routes. */
const createTstmReadRateLimit = (rateLimit, options = {}) => rateLimit({
  windowMs: 60 * 1000,
  max: options.max ?? TSTM_READ_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
});

/** Returns true when Auto-TSTM is exposed on this deployment target and capability env. */
const isTstmGenerationEnabled = (env = process.env, options = {}) =>
  isServerCapabilityEnabled(TSTM_CAPABILITY_KEY, { env, ...options });

/**
 * Returns true for the only outlook days covered by the preserved generator.
 * Day 1: issuance time through next 12Z.  Day 2: 12Z-to-12Z one day out.
 * SPC calibrated REFS thunder data (``refsct``) is only consumed for these
 * two windows; REFS cycles at 00/06/12/18Z cover both.
 */
const isSupportedDay = (day) => day === 1 || day === 2;

/** Finds a common local Conda Python on Windows. */
const getDefaultCondaPython = () => {
  if (process.platform !== 'win32') return null;
  const candidates = ['miniforge3', 'miniconda3', 'anaconda3']
    .map((folder) => path.join(os.homedir(), folder, 'python.exe'));
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
};

/** Reads a timeout supported by Node timers, falling back for invalid overrides. */
const readPositiveNumberEnv = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 2_147_483_647 ? parsed : fallback;
};

/** Resolves the Python executable used by the experimental worker. */
const getPythonCommand = (env = process.env) => (
  env.PYTHON_BIN || env.PYTHON || getDefaultCondaPython() || 'python'
);

/** Parses the generator JSON payload or throws the appropriate exit error. */
const parseGeneratorResult = (code, stdout, stderr) => {
  if (code !== 0) {
    throw new Error(stderr || `TSTM_GENERATOR_EXIT_${code}`);
  }
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error('TSTM_GENERATOR_INVALID_JSON');
  }
};

/** Reads a non-negative SIGKILL grace period, falling back to the default. */
const resolveKillGraceMs = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_KILL_GRACE_MS;
  return parsed;
};

/** Builds the Python command, arguments, and spawn options for the generator. */
const buildGeneratorSpawnConfig = (env, options) => {
  const script = path.join(__dirname, 'weather', 'generate_tstm.py');
  const args = options.ingestionMode ? [script, '--ingestion-mode'] : [script];
  return {
    command: getPythonCommand(env),
    args,
    spawnOptions: {
      cwd: __dirname,
      env: {
        ...env,
        HERBIE_DIR: env.HERBIE_DIR || path.join(__dirname, 'cache', 'herbie'),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  };
};

/** Executes the preserved GRIB2 generator while the capability is enabled. */
const runTstmGenerator = (payload, options = {}) => new Promise((resolve, reject) => {
  const env = options.env || process.env;
  const spawnProcess = options.spawnProcess || spawn;
  const timeoutMs = readPositiveNumberEnv(env.TSTM_GENERATION_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const killGraceMs = resolveKillGraceMs(options.killGraceMs);
  const { command, args, spawnOptions } = buildGeneratorSpawnConfig(env, options);
  const child = spawnProcess(command, args, spawnOptions);

  let stdout = '';
  let stderr = '';
  const state = { finished: false, timer: null, killTimer: null };
  /** Clears a pending SIGKILL escalation once the child has actually exited. */
  function clearKillTimer() {
    if (!state.killTimer) return;
    clearTimeout(state.killTimer);
    state.killTimer = null;
  }
  /** Settles the worker exactly once and clears its timeout. */
  function finish(callback) {
    if (state.finished) return;
    state.finished = true;
    clearTimeout(state.timer);
    callback();
  }
  /**
   * Asks the generator to stop and escalates to SIGKILL when it ignores
   * SIGTERM past the grace window, so a wedged Herbie/GRIB child cannot be
   * orphaned for the next ingestion cycle.
   */
  function terminate() {
    child.kill('SIGTERM');
    if (state.killTimer) return;
    state.killTimer = setTimeout(() => {
      state.killTimer = null;
      child.kill('SIGKILL');
    }, killGraceMs);
  }
  state.timer = setTimeout(() => {
    terminate();
    finish(() => reject(new Error('TSTM_GENERATION_TIMEOUT')));
  }, timeoutMs);

  child.stdout.on('data', (chunk) => {
    // Stop buffering once the worker settled; the generator may keep writing
    // during the SIGKILL grace window and must not grow memory unbounded.
    if (state.finished) return;
    stdout += chunk.toString();
    if (stdout.length > MAX_STDOUT_LENGTH) {
      terminate();
      finish(() => reject(new Error('TSTM_GENERATOR_OUTPUT_TOO_LARGE')));
    }
  });
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-MAX_STDERR_LENGTH);
  });
  child.on('error', (error) => {
    clearKillTimer();
    finish(() => reject(error));
  });
  child.stdin.on('error', () => {
    // Process failures are settled by the child error/close handlers.
  });
  child.on('close', (code) => {
    clearKillTimer();
    finish(() => {
      try {
        resolve(parseGeneratorResult(code, stdout, stderr));
      } catch (error) {
        reject(error);
      }
    });
  });
  child.stdin.end(JSON.stringify(payload));
});

const CACHE_STATE_ERRORS = {
  miss: { message: 'No cached TSTM data available.', reason: TSTM_ERROR_REASON.CACHE_MISS },
  corrupt: { message: 'Cached TSTM data is unavailable.', reason: TSTM_ERROR_REASON.CACHE_CORRUPT },
};

/** Validates day and period query params for GET /api/tstm/latest. */
const parseLatestParams = (query) => {
  const day = Number(query.day);
  if (!isSupportedDay(day)) {
    return { error: 'day must be 1 or 2.' };
  }
  const period = typeof query.period === 'string' ? query.period : 'full';
  if (!isValidPeriod(period)) {
    return { error: 'period must be full, 4hr, or 1hr.' };
  }
  return { day, period };
};

/** Sends a cached TSTM payload or the corresponding 404 cache error. */
const sendCachedTstmResponse = (res, entry) => {
  const stateError = CACHE_STATE_ERRORS[entry.state];
  if (stateError) {
    sendTstmApiError(res, 404, stateError.message, stateError.reason);
    return;
  }
  if (isCacheExpired(entry.data)) {
    sendTstmApiError(
      res,
      404,
      'Cached TSTM data has expired.',
      TSTM_ERROR_REASON.CACHE_STALE,
    );
    return;
  }
  res.json(entry.data);
};

/** Handles GET /api/tstm/latest — serves pre-cached ingestion data. */
const handleLatestRequest = (env, target) => async (req, res) => {
  const parsed = parseLatestParams(req.query);
  if (parsed.error) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const entry = await readCacheState(target, parsed.day, parsed.period, env);
  sendCachedTstmResponse(res, entry);
};

/** Handles GET /api/tstm/status — public operational cache health. */
const handleStatusRequest = (env, target) => async (_req, res) => {
  res.json(await getTstmCacheHealth(target, env));
};

/** Registers public cached-read routes in a fail-closed, default-off state. */
const registerTstmRoutes = (app, express, options = {}) => {
  const env = options.env || process.env;
  const rateLimit = options.rateLimit || require('express-rate-limit');
  const readLimiter = options.readRateLimit || createTstmReadRateLimit(rateLimit, options.readRateLimitOptions);
  const capabilityOptions = {
    env,
    exposureOverride: options.exposureOverride,
    target: options.target,
  };
  const { getServerTarget: getTarget } = require('./lib/serverTarget');
  const target = options.target || getTarget(env);
  app.get(
    '/api/tstm/latest',
    createServerCapabilityGate(TSTM_CAPABILITY_KEY, capabilityOptions),
    readLimiter,
    handleLatestRequest(env, target),
  );
  app.get(
    '/api/tstm/status',
    createServerCapabilityGate(TSTM_CAPABILITY_KEY, capabilityOptions),
    readLimiter,
    handleStatusRequest(env, target),
  );
};

/**
 * Starts the scheduled TSTM ingestion loop.  Only runs when
 * TSTM_INGESTION_ENABLED=true and the capability gate allows it.
 */
const registerTstmIngestion = (app, express, options = {}) => {
  const env = options.env || process.env;
  if (env.TSTM_INGESTION_ENABLED !== 'true') return null;
  if (!isTstmGenerationEnabled(env, options)) return null;

  const runGenerator = options.runGenerator || runTstmGenerator;
  const log = options.log || console;
  return startIngestionLoop({ env, runGenerator, log });
};

module.exports = {
  createTstmReadRateLimit,
  handleLatestRequest,
  handleStatusRequest,
  isSupportedDay,
  isTstmGenerationEnabled,
  registerTstmIngestion,
  registerTstmRoutes,
  runTstmGenerator,
  TSTM_READ_RATE_LIMIT_MAX,
};
