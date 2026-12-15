/**
 * The repository's reliable cron. GitHub's own `schedule` trigger is delayed or dropped under
 * load, so Cloudflare cron triggers start the scheduled workflows through the GitHub
 * `workflow_dispatch` API, and the workflows' own schedules are only backups. Each cron expression
 * in `wrangler.mesoscale-scheduler.jsonc` must have an entry in JOBS below.
 *
 * Both jobs are safe to start extra times: the ingest exits in seconds when the newest model cycle
 * is already published, and the beta release exits early when `main` has nothing new.
 *
 * The GitHub token is a Worker secret (GITHUB_DISPATCH_TOKEN): a fine-grained token limited to
 * this repository with only the "Actions: read and write" permission. This Worker serves no
 * requests and is deliberately separate from the public catalog Worker.
 */

const GITHUB_API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const REQUEST_TIMEOUT_MS = 15000;

/**
 * Cron expression to the workflows it starts. workflow_dispatch takes every input as a string, even
 * ones the workflow declares as `type: boolean` (this is what `gh workflow run -f` sends too).
 */
export const JOBS = {
  '12,42 * * * *': [{ workflow: 'mesoscale-ingest.yml' }],
  // Well after the ingest at :12 has finished, so the check sees the freshly published cycle.
  '32 * * * *': [{ workflow: 'mesoscale-health.yml' }],
  // Auto-TSTM publish, every 30 minutes at :07 and :37. It writes nothing when the newest guidance is
  // already stored, and it never replaces a newer stored run with an older one.
  '7,37 * * * *': [{ workflow: 'tstm-ingest.yml' }],
  '23 3,9,15,21 * * *': [
    {
      workflow: 'release-beta.yml',
      inputs: { dry_run: 'false', only_if_changed: 'true' },
    },
  ],
};

const DEFAULTS = {
  GITHUB_REPOSITORY: 'WxboySuper/Graphical-Forecast-Creator',
  WORKFLOW_REF: 'main',
};

/** A trimmed string var, or the default when it is absent, empty, or not a string. */
const setting = (env, name) => {
  const value = typeof env?.[name] === 'string' ? env[name].trim() : '';
  return value || DEFAULTS[name];
};

// Segments start with a letter or digit, so `.`, `..`, and leading dashes can never reach the URL.
const SEGMENT = '[A-Za-z0-9][A-Za-z0-9_.-]*';
const CHECKS = {
  GITHUB_REPOSITORY: new RegExp(`^${SEGMENT}/${SEGMENT}$`),
  WORKFLOW_REF: new RegExp(`^${SEGMENT}(/${SEGMENT})*$`),
};

const isSafeSetting = (name, value) => CHECKS[name].test(value) && !value.includes('..');

const WORKFLOW_FILE = new RegExp(String.raw`^${SEGMENT}\.ya?ml$`);

const isString = (value) => typeof value === 'string';
const isFlatStringMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.values(value).every(isString);
const hasSafeWorkflow = (job) => isString(job?.workflow) && WORKFLOW_FILE.test(job.workflow);
const hasValidInputs = (job) => job.inputs === undefined || isFlatStringMap(job.inputs);

/** A job must name a safe workflow file; its inputs, when present, must be a flat object of strings. */
const assertJob = (job) => {
  if (!hasSafeWorkflow(job) || !hasValidInputs(job)) throw new Error('Invalid scheduler job');
};

const readToken = (env) => {
  const token = isString(env?.GITHUB_DISPATCH_TOKEN) ? env.GITHUB_DISPATCH_TOKEN.trim() : '';
  if (!token) throw new Error('GITHUB_DISPATCH_TOKEN is not set');
  return token;
};

/** Repository and ref, each validated; an unusable value is a clear configuration error. */
const readSettings = (env) => {
  const values = Object.fromEntries(Object.keys(CHECKS).map((name) => [name, setting(env, name)]));
  const invalid = Object.entries(values).find(([name, value]) => !isSafeSetting(name, value));
  if (invalid) throw new Error(`Invalid scheduler configuration: ${invalid[0]}`);
  return values;
};

const requestInit = (token, body) => ({
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': API_VERSION,
    'User-Agent': 'gfc-scheduler',
  },
  body: JSON.stringify(body),
});

/** Reads the optional public origin and secret used for scheduler heartbeat reporting. */
const heartbeatConfiguration = (env) => {
  const origin = isString(env?.MESOSCALE_HEALTH_URL) ? env.MESOSCALE_HEALTH_URL.trim() : '';
  const token = isString(env?.OPS_HEARTBEAT_SECRET) ? env.OPS_HEARTBEAT_SECRET.trim() : '';
  return origin && token ? { origin, token } : null;
};

/**
 * Converts malformed configured origins into the scheduler's sanitized configuration error.
 *
 * @param {string} origin The configured Mesoscale health origin.
 * @returns {URL} The parsed origin URL.
 */
const parseHeartbeatOrigin = (origin) => {
  try { return new URL(origin); } catch { throw new Error('Invalid Mesoscale health URL'); }
};

/**
 * Rejects parsed origins that are not bare HTTPS origins with no userinfo, path, query, or fragment.
 *
 * @param {URL} parsedUrl The parsed configured origin.
 * @returns {void}
 */
const assertOriginOnlyHttps = (parsedUrl) => {
  if (parsedUrl.protocol !== 'https:') throw new Error('Invalid Mesoscale health URL');
  if (parsedUrl.username) throw new Error('Invalid Mesoscale health URL');
  if (parsedUrl.password) throw new Error('Invalid Mesoscale health URL');
  if (parsedUrl.pathname !== '/') throw new Error('Invalid Mesoscale health URL');
  if (parsedUrl.search) throw new Error('Invalid Mesoscale health URL');
  if (parsedUrl.hash) throw new Error('Invalid Mesoscale health URL');
};

/**
 * Parses and validates an origin-only HTTPS URL before building its heartbeat endpoint.
 *
 * @param {string} origin The configured Mesoscale health origin.
 * @returns {string} The scheduler heartbeat endpoint URL.
 */
const heartbeatEndpoint = (origin) => {
  const parsedUrl = parseHeartbeatOrigin(origin);
  assertOriginOnlyHttps(parsedUrl);
  return `${parsedUrl.origin}/internal/heartbeat/scheduler`;
};

/**
 * Reports one completed scheduler cycle to the existing Mesoscale Worker; absent setup is a no-op.
 *
 * @param {object} env The Worker environment holding the optional heartbeat configuration.
 * @param {typeof fetch} fetcher Fetch implementation used for the heartbeat request.
 * @returns {Promise<{skipped: boolean}>} Whether the heartbeat was skipped for missing setup.
 */
export const reportSchedulerHeartbeat = async (env, fetcher = fetch) => {
  const configuration = heartbeatConfiguration(env);
  if (!configuration) return { skipped: true };
  const url = heartbeatEndpoint(configuration.origin);
  const response = await fetcher(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${configuration.token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status !== 204) throw new Error(`Scheduler heartbeat failed with HTTP ${response.status}`);
  return { skipped: false };
};

/** Builds the workflow dispatch request for one job, or throws when the configuration is unusable. */
export const buildDispatchRequest = (env, job) => {
  assertJob(job);
  const token = readToken(env);
  const settings = readSettings(env);
  const body = { ref: settings.WORKFLOW_REF, ...(job.inputs ? { inputs: job.inputs } : {}) };
  return {
    url: `${GITHUB_API}/repos/${settings.GITHUB_REPOSITORY}/actions/workflows/${job.workflow}/dispatches`,
    init: requestInit(token, body),
  };
};

/** GitHub's short error message (for example "Bad credentials" or a wrong ref), never the token. */
const errorDetail = async (response) => {
  try {
    const { message } = await response.json();
    return typeof message === 'string' ? `: ${message.slice(0, 160)}` : '';
  } catch {
    return '';
  }
};

/** Starts one workflow. Never logs the token or the response body beyond a short message. */
export const dispatchJob = async (env, job, fetcher = fetch) => {
  const { url, init } = buildDispatchRequest(env, job);
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (response.status !== 204) {
    throw new Error(`Dispatching ${job.workflow} failed with HTTP ${response.status}${await errorDetail(response)}`);
  }
  return { workflow: job.workflow, dispatchedAt: new Date().toISOString() };
};

/** The jobs for a cron expression; an unknown expression is a configuration error, not a no-op. */
export const jobsForCron = (cron) => {
  const jobs = JOBS[cron];
  if (!jobs) throw new Error(`No scheduler job is defined for cron "${cron}"`);
  return jobs;
};

export default {
  async scheduled(event, env) {
    // Awaited so a missing token or a rejected dispatch fails the cron invocation visibly in Cloudflare.
    for (const job of jobsForCron(event?.cron)) await dispatchJob(env, job);
    // Observability must not fail a cron whose dispatches already succeeded.
    try {
      await reportSchedulerHeartbeat(env);
    } catch (error) {
      console.error(`Scheduler heartbeat failed: ${error.message}`);
    }
  },
  async fetch() {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  },
};
