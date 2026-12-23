import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BETTERSTACK_REQUEST_TIMEOUT_MS,
  betterStackFetch,
  createInternalIncident,
  isAlreadyResolvedOrClosed,
  listOpenInternalIncidentIds,
  listOpenMonitorIncidents,
  listOpenStatusReportIds,
  listUnresolvedRows,
  resolveInternalIncident,
  STATUS_REPORT_SCAN_MAX_PAGES,
} from './tstm-betterstack.mjs';

/** The `page` query value of each URL, in call order. */
const pagesOf = (urls) => urls.map((url) => new URL(String(url)).searchParams.get('page'));

test('resolveInternalIncident accepts 404 and varied already-resolved 409 bodies', async () => {
  const cases = [
    async () => new Response('{}', { status: 404 }),
    async () => new Response(JSON.stringify({ errors: ['Incident has already been resolved'] }), { status: 409 }),
    async () => new Response(JSON.stringify({ errors: ['already closed'] }), { status: 409 }),
  ];
  for (const handler of cases) {
    const fetchImpl = async () => handler();
    await resolveInternalIncident({ token: 't', incidentId: 'inc-1' }, fetchImpl);
  }
});

test('resolveInternalIncident rejects unrelated 409 conflicts', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ errors: ['concurrent edit'] }), { status: 409 });
  await assert.rejects(() => resolveInternalIncident({ token: 't', incidentId: 'inc-1' }, fetchImpl), /resolve failed/);
});

test('isAlreadyResolvedOrClosed does not treat 422 as terminal', () => {
  assert.equal(isAlreadyResolvedOrClosed(404, {}), true);
  assert.equal(isAlreadyResolvedOrClosed(404, { errors: ['invalid Bearer token'] }), false);
  assert.equal(isAlreadyResolvedOrClosed(404, { errors: ['Record not found'] }), true);
  assert.equal(isAlreadyResolvedOrClosed(422, { errors: ['bad field'] }), false);
  assert.equal(isAlreadyResolvedOrClosed(409, { errors: ['report is resolved'] }), true);
  assert.equal(isAlreadyResolvedOrClosed(409, { errors: ['already been resolved'] }), true);
  assert.equal(isAlreadyResolvedOrClosed(409, { errors: ['Was resolved'] }), true);
});

test('409 conflicts are terminal only when the body says resolved or closed', () => {
  assert.equal(isAlreadyResolvedOrClosed(409, { errors: ['status page is not open for updates'] }), false);
  assert.equal(isAlreadyResolvedOrClosed(409, { errors: ['Incident is closed'] }), true);
});

test('listOpenMonitorIncidents paginates when pagination numbers are strings', async () => {
  let page = 0;
  const fetchImpl = async (url) => {
    page += 1;
    const pageParam = new URL(url).searchParams.get('page');
    if (pageParam === '1') {
      return new Response(JSON.stringify({
        data: Array.from({ length: 50 }, (_, index) => ({
          id: `p1-${index}`,
          attributes: { cause: 'x' },
          relationships: { monitor: { data: { id: 'mon-7' } } },
        })),
        pagination: { page: '1', total_pages: '2' },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      data: [{
        id: 'page-two',
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      }],
      pagination: { page: '2', total_pages: '2' },
    }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(page, 2);
  assert.ok(incidents.some((row) => row.id === 'page-two'));
});

test('listOpenMonitorIncidents paginates until an empty page when metadata is absent', async () => {
  let page = 0;
  const fetchImpl = async (url) => {
    page += 1;
    const pageParam = new URL(url).searchParams.get('page');
    if (pageParam === '1') {
      return new Response(JSON.stringify({
        data: Array.from({ length: 50 }, (_, index) => ({
          id: `old-${index}`,
          attributes: { cause: 'x' },
          relationships: { monitor: { data: { id: 'mon-7' } } },
        })),
      }), { status: 200 });
    }
    if (pageParam === '2') {
      return new Response(JSON.stringify({
        data: [{
          id: 'keep-me',
          attributes: { cause: '503' },
          relationships: { monitor: { data: { id: 'mon-7' } } },
        }],
      }), { status: 200 });
    }
    if (pageParam === '3') {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    throw new Error(`unexpected page ${pageParam}`);
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(page, 3);
  assert.ok(incidents.some((row) => row.id === 'keep-me'));
});

test('listOpenMonitorIncidents continues past a short page when metadata is absent', async () => {
  let page = 0;
  const row = (id) => ({
    id,
    attributes: { cause: '503' },
    relationships: { monitor: { data: { id: 'mon-7' } } },
  });
  const fetchImpl = async (url) => {
    page += 1;
    const pageParam = new URL(url).searchParams.get('page');
    if (pageParam === '1') return new Response(JSON.stringify({ data: [row('first')] }), { status: 200 });
    if (pageParam === '2') return new Response(JSON.stringify({ data: [row('second')] }), { status: 200 });
    if (pageParam === '3') return new Response(JSON.stringify({ data: [] }), { status: 200 });
    throw new Error(`unexpected page ${pageParam}`);
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(page, 3);
  assert.deepEqual(incidents.map((incident) => incident.id), ['first', 'second']);
});

test('listOpenMonitorIncidents returns empty when rows link to other monitors', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [{
      id: 'other-monitor',
      attributes: { cause: '503' },
      relationships: { monitor: { data: { id: 'mon-other' } } },
    }],
  }), { status: 200 });
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.deepEqual(incidents, []);
});

test('listOpenMonitorIncidents rejects rows that lack an id', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [{ attributes: { cause: '503' } }],
  }), { status: 200 });
  await assert.rejects(
    () => listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl),
    /missing id/,
  );
});

test('listOpenMonitorIncidents skips and logs unlinked rows when filtering by monitor', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [{ id: 'orphan', attributes: { cause: '503' } }],
  }), { status: 200 });
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  try {
    const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
    assert.deepEqual(incidents, []);
  } finally { console.warn = originalWarn; }
  assert.ok(warnings.some((line) => line.includes('orphan')));
});

test('listOpenMonitorIncidents skips known internal incident ids that lack a monitor link', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [
      { id: 'inc-late', attributes: { cause: 'late guidance' } },
      {
        id: 'live',
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      },
    ],
    pagination: { page: 1, total_pages: 1 },
  }), { status: 200 });
  const incidents = await listOpenMonitorIncidents({
    token: 't', monitorId: 'mon-7', ignoreIncidentIds: ['inc-late'],
  }, fetchImpl);
  assert.deepEqual(incidents, [{ id: 'live', cause: '503', monitorId: 'mon-7' }]);
});

test('listOpenMonitorIncidents returns empty when the only rows are known internal incidents', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [{ id: 'inc-late', attributes: { cause: 'late guidance' } }],
    pagination: { page: 1, total_pages: 1 },
  }), { status: 200 });
  const incidents = await listOpenMonitorIncidents({
    token: 't', monitorId: 'mon-7', ignoreIncidentIds: ['inc-late'],
  }, fetchImpl);
  assert.deepEqual(incidents, []);
});

test('listOpenMonitorIncidents rejects when open incidents exceed the page cap', async () => {
  const fetchImpl = async (url) => {
    const page = new URL(url).searchParams.get('page');
    return new Response(JSON.stringify({
      data: [{
        id: `incident-${page}`,
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      }],
    }), { status: 200 });
  };
  await assert.rejects(
    () => listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl),
    /exceeded page cap/,
  );
});

test('listOpenMonitorIncidents skips an unlinked page after a linked page', async () => {
  const fetchImpl = async (url) => {
    const pageParam = new URL(url).searchParams.get('page');
    if (pageParam === '1') {
      return new Response(JSON.stringify({
        data: [{
          id: 'linked',
          attributes: { cause: '503' },
          relationships: { monitor: { data: { id: 'mon-7' } } },
        }],
        pagination: { page: 1, total_pages: 3 },
      }), { status: 200 });
    }
    if (pageParam === '2') {
      return new Response(JSON.stringify({
        data: [{ id: 'orphan', attributes: { cause: '503' } }],
        pagination: { page: 2, total_pages: 3 },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [], pagination: { page: 3, total_pages: 3 } }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.deepEqual(incidents, [{ id: 'linked', cause: '503', monitorId: 'mon-7' }]);
});

test('listOpenMonitorIncidents ignores a tracked internal incident without monitor linkage', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [{ id: 'internal-late', attributes: { cause: 'late guidance' } }],
  }), { status: 200 });
  const incidents = await listOpenMonitorIncidents({
    token: 't',
    monitorId: 'mon-7',
    ignoreIncidentIds: ['internal-late'],
  }, fetchImpl);
  assert.deepEqual(incidents, []);
});

test('listOpenMonitorIncidents skips unexpected unlinked rows on a mixed page', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [
      { id: 'orphan', attributes: { cause: '503' } },
      {
        id: 'live',
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      },
    ],
    pagination: { next_page: null },
  }), { status: 200 });
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.deepEqual(incidents, [{ id: 'live', cause: '503', monitorId: 'mon-7' }]);
});

test('listOpenMonitorIncidents stops when next_page is explicitly null', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    assert.equal(new URL(url).searchParams.get('page'), '1');
    return new Response(JSON.stringify({
      data: Array.from({ length: 50 }, (_, index) => ({
        id: `row-${index}`,
        attributes: { cause: 'x' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      })),
      pagination: { next_page: null },
    }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(calls, 1);
  assert.equal(incidents.length, 50);
});

test('listOpenMonitorIncidents skips ignored unlinked incidents without a monitor filter', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [
      { id: 'inc-late', attributes: { cause: 'late guidance' } },
      {
        id: 'live',
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      },
    ],
    pagination: { page: 1, total_pages: 1 },
  }), { status: 200 });
  const incidents = await listOpenMonitorIncidents({
    token: 't', ignoreIncidentIds: ['inc-late'],
  }, fetchImpl);
  assert.deepEqual(incidents, [{ id: 'live', cause: '503', monitorId: 'mon-7' }]);
});

test('listOpenMonitorIncidents treats an empty next_page as the last page', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      data: [{
        id: 'last',
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      }],
      pagination: { next_page: '' },
    }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(calls, 1);
  assert.deepEqual(incidents.map((incident) => incident.id), ['last']);
});

test('Better Stack fetch preserves an already aborted caller signal', async () => {
  const controller = new AbortController();
  controller.abort();
  let captured;
  await betterStackFetch(async (_url, init) => {
    captured = init;
    return new Response('{}');
  }, 'https://example.invalid', { signal: controller.signal });
  assert.equal(captured.signal.aborted, true);
});

test('listOpenMonitorIncidents trusts explicit pagination metadata across duplicate pages', async () => {
  let calls = 0;
  const row = (id) => ({
    id,
    attributes: { cause: '503' },
    relationships: { monitor: { data: { id: 'mon-7' } } },
  });
  const fetchImpl = async (url) => {
    calls += 1;
    const page = new URL(url).searchParams.get('page');
    if (page === '1') return new Response(JSON.stringify({ data: [row('first')], pagination: { page: 1, total_pages: 3 } }), { status: 200 });
    if (page === '2') return new Response(JSON.stringify({ data: [row('first')], pagination: { page: 2, total_pages: 3 } }), { status: 200 });
    return new Response(JSON.stringify({ data: [row('third')], pagination: { page: 3, total_pages: 3 } }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(calls, 3);
  assert.deepEqual(incidents.map((incident) => incident.id), ['first', 'third']);
});

test('listOpenMonitorIncidents rejects non-array data payloads', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ data: { id: 'bad' } }), { status: 200 });
  await assert.rejects(
    () => listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl),
    /invalid data/,
  );
});

test('listOpenMonitorIncidents stops on the last pagination page even with a full row page', async () => {
  let fetches = 0;
  const fetchImpl = async () => {
    fetches += 1;
    return new Response(JSON.stringify({
      data: Array.from({ length: 50 }, (_, index) => ({
        id: `final-${index}`,
        attributes: { cause: 'x' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      })),
      pagination: { page: 1, total_pages: 1 },
    }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(fetches, 1);
  assert.equal(incidents.length, 50);
});

test('listOpenMonitorIncidents treats next_page null as an explicit last page', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      data: [{
        id: 'last',
        attributes: { cause: '503' },
        relationships: { monitor: { data: { id: 'mon-7' } } },
      }],
      pagination: { next_page: null },
    }), { status: 200 });
  };
  const incidents = await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(calls, 1);
  assert.deepEqual(incidents.map((incident) => incident.id), ['last']);
});

test('Better Stack client requests use the shared timeout budget', async () => {
  assert.equal(BETTERSTACK_REQUEST_TIMEOUT_MS, 8_000);
  let captured;
  await betterStackFetch(async (_url, init) => {
    captured = init;
    return new Response('{}');
  }, 'https://example.invalid');
  assert.ok(captured.signal instanceof AbortSignal);
  assert.equal(captured.signal.aborted, false);
});

test('createInternalIncident sends only documented Better Stack fields', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url: String(url), method: init.method, headers: init.headers, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ data: { id: 'inc-123' } }), { status: 201 });
  };
  const id = await createInternalIncident({
    token: 'api-token',
    requesterEmail: 'ops@example.com',
    summary: 'summary',
    description: 'description',
  }, fetchImpl);
  assert.equal(id, 'inc-123');
  assert.equal(captured.url, 'https://incidents.betterstack.com/api/v8/incidents');
  assert.equal(captured.method, 'POST');
  assert.equal(captured.headers.Authorization, 'Bearer api-token');
  assert.deepEqual(captured.body, {
    summary: 'summary',
    description: 'description',
    requester_email: 'ops@example.com',
    email: true,
    call: false,
    sms: false,
    push: false,
    team_wait: null,
  });
  assert.equal(Object.hasOwn(captured.body, 'wait'), false);
});

test('createInternalIncident failure includes a bounded scrubbed response body', async () => {
  const responseBody = {
    errors: ['An attribute is unknown: wait'],
    requester_email: 'ops@example.com',
    echo: 'Bearer secret-token-value secret-token-value ops@example.com',
  };
  const fetchImpl = async () => new Response(JSON.stringify(responseBody), { status: 422 });
  await assert.rejects(
    () => createInternalIncident({
      token: 'secret-token-value',
      requesterEmail: 'ops@example.com',
      summary: 'summary',
      description: 'description',
    }, fetchImpl),
    (error) => {
      assert.equal(error.httpStatus, 422);
      assert.deepEqual(error.responseBody.errors, ['An attribute is unknown: wait']);
      assert.equal(error.responseBody.requester_email, '[redacted]');
      const serialized = JSON.stringify(error);
      assert.ok(!serialized.includes('secret-token-value'));
      assert.ok(!serialized.includes('ops@example.com'));
      assert.match(error.message, /internal incident create failed: HTTP 422/);
      assert.match(error.message, /An attribute is unknown: wait/);
      assert.ok(!error.message.includes('secret-token-value'));
      assert.ok(!error.message.includes('ops@example.com'));
      assert.match(error.message, /Bearer \[redacted\]/);
      assert.ok(error.message.length < 500);
      return true;
    },
  );
});

test('createInternalIncident failure with an empty response body has no null suffix', async () => {
  const fetchImpl = async () => new Response('', { status: 500 });
  await assert.rejects(
    () => createInternalIncident({
      token: 'secret-token-value',
      requesterEmail: 'ops@example.com',
      summary: 'summary',
      description: 'description',
    }, fetchImpl),
    (error) => {
      assert.equal(error.message, 'Better Stack internal incident create failed: HTTP 500');
      assert.equal(error.responseBody, undefined);
      return true;
    },
  );
});

test('resolveInternalIncident failure does not redact non-secret API mentions', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ errors: ['Invalid API token'] }), { status: 500 });
  await assert.rejects(
    () => resolveInternalIncident({ token: 't', incidentId: 'inc-1' }, fetchImpl),
    (error) => {
      assert.match(error.message, /Invalid API token/);
      assert.ok(!error.message.includes('[redacted] token'));
      return true;
    },
  );
});

test('createInternalIncident failure includes sanitized non-JSON response text', async () => {
  const fetchImpl = async () => new Response('Bad gateway for ops@example.com using secret-token-value', { status: 502 });
  await assert.rejects(
    () => createInternalIncident({
      token: 'secret-token-value',
      requesterEmail: 'ops@example.com',
      summary: 'summary',
      description: 'description',
    }, fetchImpl),
    (error) => {
      assert.match(error.message, /internal incident create failed: HTTP 502/);
      assert.match(error.message, /Bad gateway/);
      assert.ok(!error.message.includes('ops@example.com'));
      assert.ok(!error.message.includes('secret-token-value'));
      return true;
    },
  );
});

test('listOpenStatusReportIds asks for open reports and keeps only unresolved matching titles', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({
      data: [
        { id: 'r-1', attributes: { title: 'Auto-TSTM health check failing', aggregate_state: 'downtime' } },
        { id: 'r-2', attributes: { title: 'Auto-TSTM health check failing', aggregate_state: 'resolved' } },
        { id: 'r-3', attributes: { title: 'Something else', aggregate_state: 'degraded' } },
      ],
    }), { status: 200 });
  };
  const ids = await listOpenStatusReportIds({
    token: 't', statusPageId: 'sp-1', title: 'Auto-TSTM health check failing',
  }, fetchImpl);
  assert.deepEqual(ids, ['r-1']);
  const url = new URL(urls[0]);
  assert.equal(url.origin + url.pathname, 'https://incidents.betterstack.com/api/v4/status-pages/sp-1/status-reports');
  assert.equal(url.searchParams.get('sort'), '-starts_at');
});

test('listOpenStatusReportIds stops at the bounded newest window and still returns a match inside it', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    const page = Number(new URL(String(url)).searchParams.get('page'));
    const data = page === 1
      ? [{ id: 'r-open', attributes: { title: 'T', aggregate_state: 'degraded' } }]
      : [{ id: `old-${page}`, attributes: { title: 'T', aggregate_state: 'resolved' } }];
    return new Response(JSON.stringify({ data, pagination: { next_page: page + 1 } }), { status: 200 });
  };
  const ids = await listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl);
  assert.deepEqual(ids, ['r-open']);
  assert.deepEqual(pagesOf(urls), Array.from({ length: STATUS_REPORT_SCAN_MAX_PAGES }, (_, i) => String(i + 1)));
});

test('listOpenStatusReportIds returns nothing instead of throwing when history is longer than the window', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    const page = Number(new URL(String(url)).searchParams.get('page'));
    return new Response(JSON.stringify({
      data: [{ id: `old-${page}`, attributes: { title: 'T', aggregate_state: 'resolved' } }],
      pagination: { next_page: page + 1 },
    }), { status: 200 });
  };
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    assert.deepEqual(await listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl), []);
  } finally {
    console.warn = originalWarn;
  }
  assert.deepEqual(pagesOf(urls), Array.from({ length: STATUS_REPORT_SCAN_MAX_PAGES }, (_, i) => String(i + 1)));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].startsWith('[tstm-status] '), warnings[0]);
  assert.match(warnings[0], new RegExp(`scan truncated at ${STATUS_REPORT_SCAN_MAX_PAGES} pages`));
});

test('listUnresolvedRows rejects a maxPages that is not a positive integer before fetching', async () => {
  const fetchImpl = async () => { throw new Error('fetched'); };
  for (const maxPages of [0, -1, 1.5, Number.NaN, '2', undefined]) {
    await assert.rejects(
      () => listUnresolvedRows({ token: 't', label: 'L', buildUrl: () => 'https://example.invalid/', fetchImpl, maxPages }),
      /maxPages must be a positive integer/,
      `maxPages ${String(maxPages)}`,
    );
  }
});

test('open-item lookups keep each row once when a row repeats across pages', async () => {
  const report = (id) => ({ id, attributes: { title: 'T', name: 'T', aggregate_state: 'degraded' } });
  const reportPages = [
    { data: [report('r-1'), report('r-2')], pagination: { next_page: 2 } },
    { data: [report('r-2'), report('r-3')], pagination: { next_page: null } },
  ];
  let reportCalls = 0;
  const reportFetch = async () => new Response(JSON.stringify(reportPages[reportCalls++]), { status: 200 });
  assert.deepEqual(await listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, reportFetch), ['r-1', 'r-2', 'r-3']);

  const incidentPages = [
    { data: [{ id: 'i-1', attributes: { name: 'T' } }, { id: 'i-2', attributes: { name: 'T' } }], pagination: { next_page: 2 } },
    { data: [{ id: 'i-2', attributes: { name: 'T' } }, { id: 'i-3', attributes: { name: 'T' } }], pagination: { next_page: null } },
  ];
  let incidentCalls = 0;
  const incidentFetch = async () => new Response(JSON.stringify(incidentPages[incidentCalls++]), { status: 200 });
  assert.deepEqual(await listOpenInternalIncidentIds({ token: 't', summary: 'T' }, incidentFetch), ['i-1', 'i-2', 'i-3']);
});

test('open-item lookups and the monitor list share one per_page value', async () => {
  const perPageSeen = [];
  const fetchImpl = async (url) => {
    perPageSeen.push(new URL(String(url)).searchParams.get('per_page'));
    return new Response(JSON.stringify({ data: [], pagination: { next_page: null } }), { status: 200 });
  };
  await listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl);
  await listOpenInternalIncidentIds({ token: 't', summary: 'T' }, fetchImpl);
  await listOpenMonitorIncidents({ token: 't', monitorId: 'mon-7' }, fetchImpl);
  assert.equal(new Set(perPageSeen).size, 1);
});

test('open-item lookups reject a row without an id', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ data: [{ attributes: { title: 'T', name: 'T' } }] }), { status: 200 });
  await assert.rejects(() => listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl), /without an id/);
  await assert.rejects(() => listOpenInternalIncidentIds({ token: 't', summary: 'T' }, fetchImpl), /without an id/);
});

test('open-item lookups reject a row with a blank id', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ data: [{ id: ' ', attributes: { title: 'T' } }] }), { status: 200 });
  await assert.rejects(() => listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl), /without an id/);
});

test('listOpenStatusReportIds skips a report that belongs to another resource', async () => {
  const report = (id, resource) => ({
    id, attributes: { title: 'T', aggregate_state: 'degraded', affected_resources: [{ status_page_resource_id: resource }] },
  });
  const fetchImpl = async () => new Response(JSON.stringify({ data: [report('r-1', 'other'), report('r-2', 'mine')] }), { status: 200 });
  assert.deepEqual(await listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', resourceId: 'mine', title: 'T' }, fetchImpl), ['r-2']);
});

test('listOpenStatusReportIds follows explicit pagination before deciding a title is absent', async () => {
  const pages = [
    { data: [{ id: 'r-1', attributes: { title: 'T', aggregate_state: 'degraded' } }], pagination: { next_page: 2 } },
    { data: [{ id: 'r-4', attributes: { title: 'T', aggregate_state: 'degraded' } }], pagination: { next_page: null } },
  ];
  let calls = 0;
  const fetchImpl = async () => new Response(JSON.stringify(pages[calls++]), { status: 200 });
  const ids = await listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl);
  assert.deepEqual(ids, ['r-1', 'r-4']);
  assert.equal(calls, 2);
});

test('listOpenStatusReportIds rejects when the open list cannot be read', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ errors: ['down'] }), { status: 500 });
  await assert.rejects(
    () => listOpenStatusReportIds({ token: 't', statusPageId: 'sp-1', title: 'T' }, fetchImpl),
    /status report list failed: HTTP 500/,
  );
});

test('listOpenInternalIncidentIds matches unresolved incidents by summary', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({
      data: [
        { id: 'i-1', attributes: { name: 'Auto-TSTM cached guidance is late (internal)' } },
        { id: 'i-2', attributes: { name: 'Unrelated' } },
      ],
    }), { status: 200 });
  };
  const ids = await listOpenInternalIncidentIds({
    token: 't', summary: 'Auto-TSTM cached guidance is late (internal)',
  }, fetchImpl);
  assert.deepEqual(ids, ['i-1']);
  const url = new URL(urls[0]);
  assert.equal(url.pathname, '/api/v8/incidents');
  assert.equal(url.searchParams.get('resolved'), 'false');
  assert.equal(url.searchParams.has('monitor_id'), false);
});

test('listOpenInternalIncidentIds matches an incident whose only match is attributes.cause', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    data: [{ id: 'i-cause', attributes: { name: 'Something else', cause: 'Scoped late summary [mon-7]' } }],
  }), { status: 200 });
  assert.deepEqual(
    await listOpenInternalIncidentIds({ token: 't', summary: 'Scoped late summary [mon-7]' }, fetchImpl),
    ['i-cause'],
  );
});