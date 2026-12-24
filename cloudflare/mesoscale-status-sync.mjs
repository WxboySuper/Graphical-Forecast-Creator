/**
 * Better Stack sync for late mesoscale data, matching Auto-TSTM: late-only data opens a public
 * degraded report and an internal email incident. A real outage is left to the Better Stack monitor,
 * which marks the resource down from the health endpoint's 503.
 *
 * Open reports and incidents are found by title, so no state is stored.
 */

import {
  betterStackFetch,
  createInternalIncident,
  createStatusReport,
  createStatusUpdate,
  isTerminalBetterStackStateError,
  listOpenInternalIncidentIds,
  listOpenStatusReportIds,
  resolveInternalIncident,
} from './tstm-betterstack.mjs';

export const MESOSCALE_RESOURCE_NAME = 'Mesoscale data';
export const MESOSCALE_LATE_TITLE = 'Mesoscale data delayed';
export const MESOSCALE_LATE_MESSAGE = 'Some mesoscale model data is running late. The most recent cycle remains available.';
export const MESOSCALE_RECOVERY_MESSAGE = 'Mesoscale model data is current again.';
export const MESOSCALE_SUPERSEDED_MESSAGE = 'Mesoscale data availability is affected; this late-data notice is closed without a recovery announcement.';
export const MESOSCALE_INTERNAL_SUMMARY = 'Mesoscale data is late (internal)';

const RESOURCE_PAGE_LIMIT = 5;

/** `fresh`, `late`, `outage`, or `unknown` when the health endpoint gave no usable answer. */
const readMesoscaleState = async (service) => {
  const response = await service.fetch('https://gfc-mesoscale/health');
  if (response.status !== 200 && response.status !== 503) return 'unknown';
  const body = await response.json();
  if (response.status === 503) return 'outage';
  if (body?.ok !== true) return 'unknown';
  return body.stale ? 'late' : 'fresh';
};

const RESOURCES_ORIGIN = 'https://uptime.betterstack.com/';

const readResourcePage = async (url, token, fetchImpl) => {
  const response = await betterStackFetch(fetchImpl, url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Better Stack resource list failed: HTTP ${response.status}`);
  return response.json();
};

/** The next page link, only when it stays on the API origin that may receive the token. */
const nextPageUrl = (body) => {
  const next = body?.pagination?.next;
  return String(next).startsWith(RESOURCES_ORIGIN) ? next : null;
};

/** Finds the status page resource id by its public name, so no extra deployment setting is needed. */
const findResourceId = async ({ token, statusPageId }, fetchImpl) => {
  let url = `${RESOURCES_ORIGIN}api/v2/status-pages/${encodeURIComponent(statusPageId)}/resources`;
  for (let page = 0; url && page < RESOURCE_PAGE_LIMIT; page += 1) {
    const body = await readResourcePage(url, token, fetchImpl);
    const match = body.data.find((row) => row.attributes?.public_name === MESOSCALE_RESOURCE_NAME);
    if (match) return String(match.id);
    url = nextPageUrl(body);
  }
  throw new Error(`Better Stack status page has no resource named "${MESOSCALE_RESOURCE_NAME}"`);
};

const openReportIfMissing = async (api, openIds, fetchImpl) => {
  if (openIds.length) return;
  await createStatusReport({
    ...api, title: MESOSCALE_LATE_TITLE, message: MESOSCALE_LATE_MESSAGE, resourceStatus: 'degraded',
  }, fetchImpl);
};

const closeReports = async (api, openIds, message, fetchImpl) => {
  for (const reportId of openIds) {
    try {
      await createStatusUpdate({ ...api, reportId, message, resourceStatus: 'resolved' }, fetchImpl);
    } catch (error) {
      if (!isTerminalBetterStackStateError(error)) throw error;
      console.warn('[mesoscale-status] report already closed in Better Stack; skipping', reportId);
    }
  }
};

const openIncidentIfMissing = async (api, openIds, summary, fetchImpl) => {
  if (openIds.length) return;
  await createInternalIncident({
    ...api, summary, description: 'A mesoscale model is past its stale limit. See the mesoscale /status endpoint.',
  }, fetchImpl);
};

const resolveIncidents = async ({ token, requesterEmail }, openIds, fetchImpl) => {
  for (const incidentId of openIds) {
    await resolveInternalIncident({ token, incidentId, resolvedBy: requesterEmail }, fetchImpl);
  }
};

/** Incidents are shared by the whole Better Stack team, so the summary names this page's resource. */
const syncInternalIncident = async (api, mesoscaleState, fetchImpl) => {
  if (mesoscaleState === 'outage') return;
  const summary = `${MESOSCALE_INTERNAL_SUMMARY} (resource ${api.resourceId})`;
  const openIds = await listOpenInternalIncidentIds({ token: api.token, summary }, fetchImpl);
  if (mesoscaleState === 'late') await openIncidentIfMissing(api, openIds, summary, fetchImpl);
  else await resolveIncidents(api, openIds, fetchImpl);
};

/** The Better Stack settings, or null when any of them or the service binding is missing. */
const readSyncConfig = (env) => {
  const values = [env?.BETTERSTACK_API_TOKEN, env?.BETTERSTACK_STATUS_PAGE_ID, env?.BETTERSTACK_REQUESTER_EMAIL];
  if (!env?.MESOSCALE || !values.every(Boolean)) return null;
  const [token, statusPageId, requesterEmail] = values;
  return { token, statusPageId, requesterEmail };
};

const syncPublicReport = async (api, mesoscaleState, fetchImpl) => {
  const openIds = await listOpenStatusReportIds({ ...api, title: MESOSCALE_LATE_TITLE }, fetchImpl);
  if (mesoscaleState === 'late') return openReportIfMissing(api, openIds, fetchImpl);
  const message = mesoscaleState === 'fresh' ? MESOSCALE_RECOVERY_MESSAGE : MESOSCALE_SUPERSEDED_MESSAGE;
  return closeReports(api, openIds, message, fetchImpl);
};

/**
 * @param {object} options
 * @param {object} options.env Needs the MESOSCALE service binding and the Better Stack secrets.
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 * @returns {Promise<string>} The state acted on, or `skipped`.
 */
export const runMesoscaleStatusSync = async ({ env, fetchImpl = fetch }) => {
  const config = readSyncConfig(env);
  if (!config) return 'skipped';

  const mesoscaleState = await readMesoscaleState(env.MESOSCALE);
  if (mesoscaleState === 'unknown') return 'skipped';

  const api = { ...config, resourceId: await findResourceId(config, fetchImpl) };
  await syncPublicReport(api, mesoscaleState, fetchImpl);
  await syncInternalIncident(api, mesoscaleState, fetchImpl);
  return mesoscaleState;
};
