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

/** Finds the status page resource id by its public name, so no extra deployment setting is needed. */
const findResourceId = async ({ token, statusPageId }, fetchImpl) => {
  let url = `https://uptime.betterstack.com/api/v2/status-pages/${encodeURIComponent(statusPageId)}/resources`;
  for (let page = 0; url && page < RESOURCE_PAGE_LIMIT; page += 1) {
    const response = await betterStackFetch(fetchImpl, url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Better Stack resource list failed: HTTP ${response.status}`);
    const body = await response.json();
    const match = (body?.data ?? []).find((row) => row?.attributes?.public_name === MESOSCALE_RESOURCE_NAME);
    if (match) return String(match.id);
    const next = body?.pagination?.next;
    url = typeof next === 'string' && next.startsWith('https://uptime.betterstack.com/') ? next : null;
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
    }
  }
};

const syncInternalIncident = async (api, mesoscaleState, fetchImpl) => {
  if (mesoscaleState === 'outage') return;
  const { token, requesterEmail } = api;
  const summary = MESOSCALE_INTERNAL_SUMMARY;
  const openIds = await listOpenInternalIncidentIds({ token, summary }, fetchImpl);
  if (mesoscaleState === 'late') {
    if (!openIds.length) {
      await createInternalIncident({
        token, requesterEmail, summary, description: 'A mesoscale model is past its stale limit. See the mesoscale /status endpoint.',
      }, fetchImpl);
    }
    return;
  }
  for (const incidentId of openIds) {
    await resolveInternalIncident({ token, incidentId, resolvedBy: requesterEmail }, fetchImpl);
  }
};

/**
 * @param {object} options
 * @param {object} options.env Needs the MESOSCALE service binding and the Better Stack secrets.
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 * @returns {Promise<string>} The state acted on, or `skipped`.
 */
export const runMesoscaleStatusSync = async ({ env, fetchImpl = fetch }) => {
  const token = env?.BETTERSTACK_API_TOKEN;
  const statusPageId = env?.BETTERSTACK_STATUS_PAGE_ID;
  const requesterEmail = env?.BETTERSTACK_REQUESTER_EMAIL;
  if (!env?.MESOSCALE || !token || !statusPageId || !requesterEmail) return 'skipped';

  const mesoscaleState = await readMesoscaleState(env.MESOSCALE);
  if (mesoscaleState === 'unknown') return 'skipped';

  const resourceId = await findResourceId({ token, statusPageId }, fetchImpl);
  const api = { token, statusPageId, resourceId, requesterEmail };
  const openIds = await listOpenStatusReportIds({ ...api, title: MESOSCALE_LATE_TITLE }, fetchImpl);
  if (mesoscaleState === 'late') await openReportIfMissing(api, openIds, fetchImpl);
  else {
    const message = mesoscaleState === 'fresh' ? MESOSCALE_RECOVERY_MESSAGE : MESOSCALE_SUPERSEDED_MESSAGE;
    await closeReports(api, openIds, message, fetchImpl);
  }
  await syncInternalIncident(api, mesoscaleState, fetchImpl);
  return mesoscaleState;
};
