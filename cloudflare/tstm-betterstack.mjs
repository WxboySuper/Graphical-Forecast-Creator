/**
 * Better Stack status page and incident API client (fetch-injectable for tests).
 * API-created status reports intentionally set notify_subscribers: false.
 */

export const BETTERSTACK_REQUEST_TIMEOUT_MS = 8_000;
const INCIDENTS_ORIGIN = 'https://incidents.betterstack.com';
const INCIDENTS_PER_PAGE = 50;
const INCIDENTS_MAX_PAGES = 20;

const authHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
});

const parseJson = async (response) => {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
};

/**
 * @param {typeof globalThis.fetch} fetchImpl
 * @param {string} url
 * @param {RequestInit} [init]
 */
export const betterStackFetch = (fetchImpl, url, init = {}) => {
  const signal = init.signal ?? AbortSignal.timeout(BETTERSTACK_REQUEST_TIMEOUT_MS);
  return fetchImpl(url, { ...init, signal });
};

/**
 * @param {number} status
 * @param {unknown} body
 */
export const isAlreadyResolvedOrClosed = (status, body) => {
  if (status === 404) return true;
  if (status !== 409) return false;
  const text = JSON.stringify(body?.errors ?? body ?? '').toLowerCase();
  return /already\s+(been\s+)?(resolved|closed)|has\s+already\s+been\s+resolved|was\s+resolved|incident\s+is\s+resolved|not\s+open|cannot\s+be\s+resolved/.test(text);
};

/**
 * Terminal for clearing a tracked status-page report id (updates only).
 *
 * @param {number} status
 * @param {unknown} body
 */
export const isTerminalStatusUpdateFailure = (status, body) => {
  if (status === 404) return true;
  if (status !== 409) return false;
  const text = JSON.stringify(body?.errors ?? body ?? '').toLowerCase();
  return /already\s+(resolved|closed)|report\s+is\s+resolved|was\s+resolved|not\s+open/.test(text);
};

/**
 * @param {unknown} error
 */
export const isTerminalBetterStackStateError = (error) => {
  if (!error || typeof error !== 'object') return false;
  const httpStatus = /** @type {{ httpStatus?: number }} */ (error).httpStatus;
  const responseBody = /** @type {{ responseBody?: unknown }} */ (error).responseBody;
  if (typeof httpStatus !== 'number') return false;
  return isTerminalStatusUpdateFailure(httpStatus, responseBody)
    || isAlreadyResolvedOrClosed(httpStatus, responseBody);
};

/**
 * @param {string} label
 * @param {number} status
 * @param {unknown} body
 */
const apiError = (label, status, body) => {
  const error = new Error(`${label}: HTTP ${status} ${JSON.stringify(body?.errors ?? body ?? '')}`);
  error.httpStatus = status;
  error.responseBody = body;
  return error;
};

const resourceRef = (resourceId, status) => ({
  status_page_resource_id: String(resourceId),
  status,
});

/**
 * @param {object} options
 * @param {string} options.token
 * @param {string} options.statusPageId
 * @param {string} options.resourceId
 * @param {string} title
 * @param {string} message
 * @param {'degraded'|'downtime'} resourceStatus
 * @param {typeof globalThis.fetch} fetchImpl
 */
export const createStatusReport = async ({
  token, statusPageId, resourceId, title, message, resourceStatus,
}, fetchImpl = fetch) => {
  const response = await betterStackFetch(fetchImpl,
    `${INCIDENTS_ORIGIN}/api/v4/status-pages/${statusPageId}/status-reports`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        title,
        message,
        report_type: 'manual',
        notify_subscribers: false,
        affected_resources: [resourceRef(resourceId, resourceStatus)],
      }),
    },
  );
  const body = await parseJson(response);
  if (!response.ok) throw apiError('Better Stack status report create failed', response.status, body);
  const id = String(body?.data?.id ?? body?.id ?? '').trim();
  if (!id) throw new Error('Better Stack status report create returned no id');
  return id;
};

/**
 * @param {object} options
 * @param {string} reportId
 * @param {string} message
 * @param {'degraded'|'downtime'|'resolved'} resourceStatus
 */
export const createStatusUpdate = async ({
  token, statusPageId, resourceId, reportId, message, resourceStatus,
}, fetchImpl = fetch) => {
  const response = await betterStackFetch(fetchImpl,
    `${INCIDENTS_ORIGIN}/api/v4/status-pages/${statusPageId}/status-reports/${reportId}/status-updates`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        message,
        notify_subscribers: false,
        affected_resources: [resourceRef(resourceId, resourceStatus)],
      }),
    },
  );
  if (response.ok) return;
  const body = await parseJson(response);
  throw apiError('Better Stack status update failed', response.status, body);
};

/**
 * @param {object} options
 */
export const createInternalIncident = async ({
  token, requesterEmail, summary, description,
}, fetchImpl = fetch) => {
  const response = await betterStackFetch(fetchImpl, `${INCIDENTS_ORIGIN}/api/v8/incidents`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      summary,
      description,
      requester_email: requesterEmail,
      email: true,
      call: false,
      sms: false,
      push: false,
      team_wait: null,
      wait: null,
    }),
  });
  const body = await parseJson(response);
  if (!response.ok) throw apiError('Better Stack internal incident create failed', response.status, body);
  const id = String(body?.data?.id ?? '').trim();
  if (!id) throw new Error('Better Stack internal incident create returned no id');
  return id;
};

/**
 * @param {object} options
 */
export const resolveInternalIncident = async ({
  token, incidentId, resolvedBy = 'API',
}, fetchImpl = fetch) => {
  const response = await betterStackFetch(fetchImpl, `${INCIDENTS_ORIGIN}/api/v8/incidents/${incidentId}/resolve`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ resolved_by: resolvedBy }),
  });
  if (response.ok) return;
  const body = await parseJson(response);
  if (isAlreadyResolvedOrClosed(response.status, body)) return;
  throw apiError('Better Stack incident resolve failed', response.status, body);
};

/**
 * @param {object} options
 * @returns {Promise<Array<{id: string, cause: string|null, monitorId: string|null}>>}
 */
/**
 * @param {unknown} body
 * @param {Array<unknown>} rows
 */
const incidentListHasNextPage = (body, rows) => {
  const pagination = body?.pagination ?? body?.meta?.pagination;
  if (pagination && typeof pagination === 'object') {
    if (pagination.next_page != null) return true;
    if (pagination.next != null) return true;
    if (
      typeof pagination.page === 'number'
      && typeof pagination.total_pages === 'number'
      && pagination.page < pagination.total_pages
    ) return true;
    if (
      typeof pagination.current_page === 'number'
      && typeof pagination.total_pages === 'number'
      && pagination.current_page < pagination.total_pages
    ) return true;
    return false;
  }
  return rows.length >= INCIDENTS_PER_PAGE;
};

export const listOpenMonitorIncidents = async ({
  token, monitorId,
}, fetchImpl = fetch) => {
  const monitorFilter = monitorId ? String(monitorId) : '';
  const incidents = [];
  const seenIds = new Set();
  let rowsWithId = 0;
  let rowsMissingLinkage = 0;
  let totalRowsSeen = 0;
  for (let page = 1; page <= INCIDENTS_MAX_PAGES; page += 1) {
    const url = new URL(`${INCIDENTS_ORIGIN}/api/v8/incidents`);
    url.searchParams.set('resolved', 'false');
    if (monitorFilter) url.searchParams.set('monitor_id', monitorFilter);
    url.searchParams.set('per_page', String(INCIDENTS_PER_PAGE));
    url.searchParams.set('page', String(page));
    const response = await betterStackFetch(fetchImpl, url.toString(), { headers: authHeaders(token) });
    const body = await parseJson(response);
    if (!response.ok) throw apiError('Better Stack incident list failed', response.status, body);
    const rows = Array.isArray(body?.data) ? body.data : [];
    totalRowsSeen += rows.length;
    if (rows.length === 0) break;
    for (const row of rows) {
      const id = row?.id;
      if (id === undefined || id === null) continue;
      rowsWithId += 1;
      const relationshipId = row.relationships?.monitor?.data?.id;
      if (monitorFilter) {
        if (!relationshipId) {
          rowsMissingLinkage += 1;
          console.error('[tstm-bs] skipping open incident without monitor linkage', { id: String(id) });
          continue;
        }
        if (String(relationshipId) !== monitorFilter) continue;
      }
      const incidentId = String(id);
      if (seenIds.has(incidentId)) continue;
      seenIds.add(incidentId);
      incidents.push({
        id: incidentId,
        cause: row.attributes?.cause ?? null,
        monitorId: relationshipId ? String(relationshipId) : null,
      });
    }
    const hasNext = incidentListHasNextPage(body, rows);
    if (!hasNext) break;
    if (page === INCIDENTS_MAX_PAGES) {
      throw apiError('Better Stack open incident list exceeded page cap', 200, {
        truncated: true,
        pages: INCIDENTS_MAX_PAGES,
      });
    }
  }
  if (monitorFilter && rowsWithId === 0 && totalRowsSeen > 0) {
    throw apiError('Better Stack incident list rows had no id', 200, { invalidRows: true });
  }
  if (monitorFilter && rowsWithId > 0 && rowsMissingLinkage === rowsWithId) {
    throw apiError('Better Stack incident list had no monitor-linked rows', 200, { unlinked: true });
  }
  return incidents;
};

export const LATE_DEGRADED_TITLE = 'Auto-TSTM guidance is running late';
export const LATE_DEGRADED_MESSAGE = 'Cached Auto-TSTM Day 1 or Day 2 guidance is older than expected (Day 1 vs REFS cycle deadlines; Day 2 vs its freshness window). The service remains available; fresh guidance will return after the next successful publish.';
export const LATE_RECOVERY_MESSAGE = 'Auto-TSTM guidance is fresh again for all tracked days.';
export const LATE_SUPERSEDED_BY_OUTAGE_MESSAGE = 'Auto-TSTM availability is degraded; this late-data notice is closed without a recovery announcement.';
export const LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE = 'Auto-TSTM availability is also degraded; this late-data notice is superseded by the outage report.';
export const LATE_SUPERSEDED_BY_MONITOR_MESSAGE = 'Auto-TSTM monitor downtime is active; this late-data notice is closed while the outage is investigated.';

export const MONITOR_DOWN_TITLE = 'Auto-TSTM health check failing';
export const MONITOR_DOWN_MESSAGE = 'Monitoring detected that Auto-TSTM stopped responding on beta. The issue is being investigated and updates will follow.';
export const MONITOR_RECOVERY_MESSAGE = 'Auto-TSTM is responding again on beta. A write-up will follow.';

export const INTERNAL_LATE_SUMMARY = 'Auto-TSTM cached guidance is late (internal)';
export const INTERNAL_LATE_DESCRIPTION = 'The scheduled freshness check found Day 1 or Day 2 guidance past its expected deadline (REFS cycles for Day 1, 25-hour ingest window for Day 2). This is an internal alert; the public status page shows degraded, not a full outage.';