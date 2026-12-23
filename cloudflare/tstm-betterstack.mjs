/**
 * Better Stack status page and incident API client (fetch-injectable for tests).
 * API-created status reports intentionally set notify_subscribers: false.
 */

import { scrubLogText } from './log-scrub.mjs';

export const BETTERSTACK_REQUEST_TIMEOUT_MS = 8_000;
const INCIDENTS_ORIGIN = 'https://incidents.betterstack.com';
/** The one per_page used by every Better Stack list this client reads. */
const LIST_PER_PAGE = 50;
const INCIDENTS_MAX_PAGES = 20;
/**
 * Status reports are listed newest first and there is no resolved filter, so an open-item lookup
 * reads only this many newest pages. An open report is recent; history beyond the window is not read.
 */
export const STATUS_REPORT_SCAN_MAX_PAGES = 2;
const ERROR_BODY_MAX_LENGTH = 300;
const MIN_REDACT_SECRET_LENGTH = 6;

const authHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
});

const readResponseBody = async (response) => {
  let text = '';
  try {
    text = await response.text();
  } catch {
    return { body: undefined, text: '' };
  }
  if (!text) return { body: undefined, text: '' };
  try {
    return { body: JSON.parse(text), text };
  } catch {
    return { body: undefined, text };
  }
};

/**
 * @param {typeof globalThis.fetch} fetchImpl
 * @param {string} url
 * @param {RequestInit} [init]
 */
export const betterStackFetch = (fetchImpl, url, init = {}) => {
  const timeoutSignal = AbortSignal.timeout(BETTERSTACK_REQUEST_TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
  return fetchImpl(url, { ...init, signal });
};

/**
 * @param {number} status
 * @param {unknown} body
 */
export const isAlreadyResolvedOrClosed = (status, body) => {
  const text = JSON.stringify(body?.errors ?? body ?? '').toLowerCase();
  if (status === 404) {
    if (/invalid|unauthorized|forbidden|permission|bearer|token|route|method/.test(text)) return false;
    if (!text || text === '""' || text === '{}' || text === 'null' || text === '[]') return true;
    return /not\s*found|unknown|does\s*not\s*exist|resolved|closed|no\s*longer/.test(text);
  }
  if (status !== 409) return false;
  return /already\s+(been\s+)?(resolved|closed)|has\s+already\s+been\s+resolved|was\s+resolved|incident\s+is\s+(resolved|closed)|report\s+is\s+(resolved|closed)/.test(text);
};

const terminalStatusUpdateFailure = (status, body) => {
  if (status === 404) {
    const text = JSON.stringify(body?.errors ?? body ?? '').toLowerCase();
    return /\breport\b|\bincident\b/.test(text);
  }
  return isAlreadyResolvedOrClosed(status, body);
};

/**
 * @param {unknown} error
 */
export const isTerminalBetterStackStateError = (error) => {
  if (!error || typeof error !== 'object') return false;
  const httpStatus = /** @type {{ httpStatus?: number }} */ (error).httpStatus;
  const responseBody = /** @type {{ responseBody?: unknown }} */ (error).responseBody;
  if (typeof httpStatus !== 'number') return false;
  return terminalStatusUpdateFailure(httpStatus, responseBody);
};

/** Replaces literal configured secret values before general log scrubbing. */
const redactSecrets = (value, secrets) => {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length < MIN_REDACT_SECRET_LENGTH) continue;
    text = text.split(secret).join('[redacted]');
  }
  return text;
};

/** Recursively scrubs strings in a parsed response body before attaching it to an error. */
const sanitizeBody = (value, secrets) => {
  if (typeof value === 'string') return scrubLogText(redactSecrets(value, secrets), Number.POSITIVE_INFINITY);
  if (Array.isArray(value)) return value.map((item) => sanitizeBody(item, secrets));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeBody(item, secrets)]));
  }
  return value;
};

/** Builds a bounded, readable, scrubbed snippet of an API response body for error messages. */
const bodySnippet = (body, text = '', secrets = []) => {
  let raw = '';
  if (typeof text === 'string' && text.trim()) raw = text;
  else if (body !== undefined && body !== null) raw = JSON.stringify(body);
  if (!raw) return '';
  return scrubLogText(redactSecrets(raw, secrets), ERROR_BODY_MAX_LENGTH);
};

/**
 * @param {string} label
 * @param {number} status
 * @param {unknown} body
 * @param {{ text?: string, secrets?: string[] }} [options]
 */
const apiError = (label, status, body, { text = '', secrets = [] } = {}) => {
  const snippet = bodySnippet(body, text, secrets);
  const error = new Error(snippet ? `${label}: HTTP ${status}: ${snippet}` : `${label}: HTTP ${status}`);
  error.httpStatus = status;
  error.responseBody = sanitizeBody(body, secrets);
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
    `${INCIDENTS_ORIGIN}/api/v4/status-pages/${encodeURIComponent(statusPageId)}/status-reports`,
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
  const { body, text } = await readResponseBody(response);
  if (!response.ok) throw apiError('Better Stack status report create failed', response.status, body, { text, secrets: [token] });
  const id = String(body?.data?.id ?? body?.id ?? '').trim();
  if (!id) throw new Error(`Better Stack status report create returned no id: ${bodySnippet(body, text, [token])}`);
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
    `${INCIDENTS_ORIGIN}/api/v4/status-pages/${encodeURIComponent(statusPageId)}/status-reports/${encodeURIComponent(reportId)}/status-updates`,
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
  const { body, text } = await readResponseBody(response);
  throw apiError('Better Stack status update failed', response.status, body, { text, secrets: [token] });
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
    }),
  });
  const { body, text } = await readResponseBody(response);
  if (!response.ok) throw apiError('Better Stack internal incident create failed', response.status, body, { text, secrets: [token, requesterEmail] });
  const id = String(body?.data?.id ?? '').trim();
  if (!id) throw new Error(`Better Stack internal incident create returned no id: ${bodySnippet(body, text, [token, requesterEmail])}`);
  return id;
};

/**
 * @param {object} options
 */
export const resolveInternalIncident = async ({
  token, incidentId, resolvedBy = 'API',
}, fetchImpl = fetch) => {
  const response = await betterStackFetch(fetchImpl, `${INCIDENTS_ORIGIN}/api/v8/incidents/${encodeURIComponent(incidentId)}/resolve`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ resolved_by: resolvedBy }),
  });
  if (response.ok) return;
  const { body, text } = await readResponseBody(response);
  if (isAlreadyResolvedOrClosed(response.status, body)) return;
  throw apiError('Better Stack incident resolve failed', response.status, body, { text, secrets: [token, resolvedBy] });
};

/**
 * @param {unknown} body
 * @param {Array<unknown>} rows
 */
const incidentListHasNextPage = (body, rows) => {
  const pagination = body?.pagination ?? body?.meta?.pagination;
  if (pagination && typeof pagination === 'object') {
    if ('next_page' in pagination) {
      const nextPage = pagination.next_page;
      return { hasNext: nextPage !== null && nextPage !== undefined && nextPage !== false && nextPage !== '', explicit: true };
    }
    if ('next' in pagination) {
      const next = pagination.next;
      return { hasNext: next !== null && next !== undefined && next !== false && next !== '', explicit: true };
    }
    const page = Number(pagination.page ?? pagination.current_page);
    const totalPages = Number(pagination.total_pages);
    if (Number.isFinite(page) && Number.isFinite(totalPages)) {
      return { hasNext: page < totalPages, explicit: true };
    }
    return { hasNext: rows.length > 0, explicit: false };
  }
  return { hasNext: rows.length > 0, explicit: false };
};

/**
 * @param {object} options
 * @param {string} options.token
 * @param {string} [options.monitorId]
 * @param {string[]} [options.ignoreIncidentIds] Known internal incident ids without a monitor link.
 * @returns {Promise<Array<{id: string, cause: string|null, monitorId: string|null}>>}
 */
export const listOpenMonitorIncidents = async ({
  token, monitorId, ignoreIncidentIds = [],
}, fetchImpl = fetch) => {
  const monitorFilter = monitorId ? String(monitorId) : '';
  const ignoredIds = new Set(ignoreIncidentIds.map(String).filter(Boolean));
  const incidents = [];
  const seenIds = new Set();
  const seenRowIds = new Set();
  for (let page = 1; page <= INCIDENTS_MAX_PAGES; page += 1) {
    const url = new URL(`${INCIDENTS_ORIGIN}/api/v8/incidents`);
    url.searchParams.set('resolved', 'false');
    if (monitorFilter) url.searchParams.set('monitor_id', monitorFilter);
    url.searchParams.set('per_page', String(LIST_PER_PAGE));
    url.searchParams.set('page', String(page));
    const response = await betterStackFetch(fetchImpl, url.toString(), { headers: authHeaders(token) });
    const { body, text } = await readResponseBody(response);
    if (!response.ok) throw apiError('Better Stack incident list failed', response.status, body, { text, secrets: [token] });
    if (!Array.isArray(body?.data)) {
      throw apiError('Better Stack incident list had invalid data', response.status, body, { text, secrets: [token] });
    }
    const rows = body.data;
    if (rows.length === 0) break;
    let pageHasNewRows = false;
    for (const row of rows) {
      const id = row?.id;
      if (id === undefined || id === null) {
        throw apiError('Better Stack incident list row missing id', 200, { invalidRows: true }, { secrets: [token] });
      }
      const rowId = String(id);
      if (!seenRowIds.has(rowId)) {
        seenRowIds.add(rowId);
        pageHasNewRows = true;
      }
      const relationshipId = row.relationships?.monitor?.data?.id;
      if (!relationshipId && ignoredIds.has(rowId)) continue;
      if (monitorFilter) {
        if (!relationshipId) {
          console.warn('[tstm-status] skipping unlinked incident row', rowId);
          continue;
        }
        if (String(relationshipId) !== monitorFilter) continue;
      }
      const incidentId = rowId;
      if (seenIds.has(incidentId)) continue;
      seenIds.add(incidentId);
      incidents.push({
        id: incidentId,
        cause: row.attributes?.cause ?? null,
        monitorId: relationshipId ? String(relationshipId) : null,
      });
    }
    const { hasNext, explicit } = incidentListHasNextPage(body, rows);
    if (!hasNext || (!explicit && !pageHasNewRows)) break;
    if (page === INCIDENTS_MAX_PAGES) {
      throw apiError('Better Stack open incident list exceeded page cap', 200, {
        truncated: true,
        pages: INCIDENTS_MAX_PAGES,
      }, { secrets: [token] });
    }
  }
  return incidents;
};

/**
 * Whether to request the next page. An explicit next-page flag decides when the API sends one.
 * Without one, only a full page that adds new rows continues, so a repeating API cannot loop forever.
 *
 * @param {object} body
 * @param {boolean} pageHasNewRows
 */
const hasMorePages = (body, pageHasNewRows) => {
  if (body.data.length === 0) return false;
  const { hasNext, explicit } = incidentListHasNextPage(body, body.data);
  if (explicit) return hasNext;
  return body.data.length >= LIST_PER_PAGE && pageHasNewRows;
};

/**
 * Collects unresolved rows from a paged Better Stack list, keeping each row id once even when a
 * page repeats a row from the one before it. Throws on any unreadable page so a caller never
 * mistakes a failed lookup for "nothing open" and creates a duplicate.
 *
 * With `truncateAtMaxPages`, stopping at `maxPages` returns the rows read so far instead of
 * throwing. Only the status-report window uses that, because its history has no bound.
 *
 * @param {object} options
 * @param {string} options.token
 * @param {string} options.label
 * @param {(page: number) => string} options.buildUrl
 * @param {typeof globalThis.fetch} options.fetchImpl
 * @param {number} options.maxPages
 * @param {boolean} [options.truncateAtMaxPages]
 * @returns {Promise<Array<{id?: unknown, attributes?: {title?: unknown, aggregate_state?: unknown, name?: unknown, cause?: unknown}}>>}
 */
export const listUnresolvedRows = async ({
  token, label, buildUrl, fetchImpl, maxPages, truncateAtMaxPages = false,
}) => {
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new RangeError(`${label}: maxPages must be a positive integer`);
  }
  const rows = [];
  const seenIds = new Set();
  for (let page = 1; page <= maxPages; page += 1) {
    const response = await betterStackFetch(fetchImpl, buildUrl(page), { headers: authHeaders(token) });
    const { body, text } = await readResponseBody(response);
    if (!response.ok) throw apiError(`${label} failed`, response.status, body, { text, secrets: [token] });
    if (!Array.isArray(body?.data)) throw apiError(`${label} had invalid data`, response.status, body, { text, secrets: [token] });
    if (body.data.some((row) => String(row?.id ?? '').trim() === '')) {
      throw apiError(`${label} had a row without an id`, response.status, body, { text, secrets: [token] });
    }
    let pageHasNewRows = false;
    for (const row of body.data) {
      const id = String(row.id).trim();
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      pageHasNewRows = true;
      rows.push(row);
    }
    if (!hasMorePages(body, pageHasNewRows)) return rows;
  }
  if (truncateAtMaxPages) {
    console.warn(`[tstm-status] ${label} scan truncated at ${maxPages} pages; older rows were not read`);
    return rows;
  }
  throw apiError(`${label} exceeded page cap`, 200, { truncated: true, pages: maxPages }, { secrets: [token] });
};

/** A report that lists no resources is kept; one that lists only other resources is not ours. */
const coversResource = (row, resourceId) => {
  const affected = row.attributes?.affected_resources;
  if (!resourceId || !Array.isArray(affected) || affected.length === 0) return true;
  return affected.some((item) => String(item?.status_page_resource_id) === String(resourceId));
};

/**
 * Ids of open (unresolved) status reports on the page with this exact title.
 * Used before creating a report so a lost create id or unpersisted create is reused, not duplicated.
 *
 * The v4 status-reports list has no resolved filter, so closed reports are dropped here by
 * `aggregate_state`. The list is newest first and only STATUS_REPORT_SCAN_MAX_PAGES pages are
 * read: a match inside that window is returned, and older history never fails the lookup.
 *
 * @param {object} options
 * @param {string} options.token
 * @param {string} options.statusPageId
 * @param {string} [options.resourceId] skip reports that list only other resources
 * @param {string|string[]} options.title one title, or several to read in a single scan
 * @param {typeof globalThis.fetch} [fetchImpl]
 * @returns {Promise<Record<string, string[]>>} open report ids keyed by title
 */
export const listOpenStatusReportIdsByTitle = async ({
  token, statusPageId, resourceId, title,
}, fetchImpl = fetch) => {
  const rows = await listUnresolvedRows({
    token,
    label: 'Better Stack status report list',
    fetchImpl,
    maxPages: STATUS_REPORT_SCAN_MAX_PAGES,
    truncateAtMaxPages: true,
    buildUrl: (page) => {
      const url = new URL(`${INCIDENTS_ORIGIN}/api/v4/status-pages/${encodeURIComponent(statusPageId)}/status-reports`);
      url.searchParams.set('sort', '-starts_at');
      url.searchParams.set('per_page', String(LIST_PER_PAGE));
      url.searchParams.set('page', String(page));
      return url.toString();
    },
  });
  const titles = Array.isArray(title) ? title : [title];
  return Object.fromEntries(titles.map((item) => [item, rows
    .filter((row) => row.attributes?.title === item && row.attributes?.aggregate_state !== 'resolved')
    .filter((row) => coversResource(row, resourceId))
    .map((row) => String(row.id))]));
};

/** Single-title form of {@link listOpenStatusReportIdsByTitle}. */
export const listOpenStatusReportIds = async (options, fetchImpl = fetch) => (
  (await listOpenStatusReportIdsByTitle(options, fetchImpl))[options.title]
);

/**
 * Ids of open (unresolved) internal incidents with this exact summary.
 * Internal incidents are not linked to a monitor, so they are matched by summary alone.
 *
 * The v8 list returns the text as `name` (and `cause` for manual incidents), not `summary`.
 *
 * @param {object} options
 * @param {string} options.token
 * @param {string} options.summary
 * @param {typeof globalThis.fetch} [fetchImpl]
 * @returns {Promise<string[]>}
 */
export const listOpenInternalIncidentIds = async ({ token, summary }, fetchImpl = fetch) => {
  const rows = await listUnresolvedRows({
    token,
    label: 'Better Stack internal incident list',
    fetchImpl,
    maxPages: INCIDENTS_MAX_PAGES,
    buildUrl: (page) => {
      const url = new URL(`${INCIDENTS_ORIGIN}/api/v8/incidents`);
      url.searchParams.set('resolved', 'false');
      url.searchParams.set('per_page', String(LIST_PER_PAGE));
      url.searchParams.set('page', String(page));
      return url.toString();
    },
  });
  return rows
    .filter((row) => [row.attributes?.name, row.attributes?.cause].includes(summary))
    .map((row) => String(row.id));
};

export const LATE_DEGRADED_TITLE = 'Auto-TSTM guidance is running late';
export const LATE_DEGRADED_MESSAGE = 'Cached Auto-TSTM Day 1 or Day 2 guidance is older than expected (Day 1 vs REFS cycle deadlines; Day 2 vs its freshness window). The service remains available; fresh guidance will return after the next successful publish.';
export const LATE_RECOVERY_MESSAGE = 'Auto-TSTM guidance is fresh again for all tracked days.';
export const LATE_SUPERSEDED_BY_OUTAGE_MESSAGE = 'Auto-TSTM availability is degraded; this late-data notice is closed without a recovery announcement.';
export const LATE_SUPERSEDED_LATE_AND_OUTAGE_MESSAGE = 'Auto-TSTM availability is also degraded; this late-data notice is superseded by the outage report.';
export const LATE_SUPERSEDED_BY_MONITOR_MESSAGE = 'Auto-TSTM monitor downtime is active; this late-data notice is closed while the outage is investigated.';
export const LATE_ROLLBACK_MESSAGE = 'This late-data notice was withdrawn because status tracking could not be saved. The next sync will re-evaluate Auto-TSTM guidance.';
export const MONITOR_OUTAGE_ROLLBACK_MESSAGE = 'This downtime notice was withdrawn because status tracking could not be saved. The next sync will re-evaluate Auto-TSTM monitor health.';

export const MONITOR_DOWN_TITLE = 'Auto-TSTM health check failing';
export const MONITOR_DOWN_MESSAGE = 'Monitoring detected that Auto-TSTM stopped responding on beta. The issue is being investigated and updates will follow.';
export const MONITOR_RECOVERY_MESSAGE = 'Auto-TSTM is responding again on beta. A write-up will follow.';

export const INTERNAL_LATE_SUMMARY = 'Auto-TSTM cached guidance is late (internal)';
export const INTERNAL_LATE_DESCRIPTION = 'The scheduled freshness check found Day 1 or Day 2 guidance past its expected deadline (REFS cycles for Day 1, ingest window for Day 2). This is an internal alert; the public status page shows degraded, not a full outage.';
