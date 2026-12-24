import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MESOSCALE_INTERNAL_SUMMARY, MESOSCALE_LATE_TITLE, MESOSCALE_RECOVERY_MESSAGE, runMesoscaleStatusSync,
} from './mesoscale-status-sync.mjs';

const envFor = (status, body) => ({
  MESOSCALE: { fetch: async () => Response.json(body, { status }) },
  BETTERSTACK_API_TOKEN: 'test-token-value',
  BETTERSTACK_STATUS_PAGE_ID: '1',
  BETTERSTACK_REQUESTER_EMAIL: 'ops@example.test',
});

const fakeBetterStack = ({ open = false } = {}) => {
  const writes = [];
  const fetchImpl = async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (init.method === 'POST') {
      writes.push({ pathname, body: JSON.parse(init.body) });
      return Response.json({ data: { id: '9' } }, { status: 201 });
    }
    if (pathname.endsWith('/resources')) return Response.json({ data: [{ id: '77', attributes: { public_name: 'Mesoscale data' } }] });
    if (pathname.endsWith('/status-reports')) {
      return Response.json({ data: open ? [{ id: '5', attributes: { title: MESOSCALE_LATE_TITLE, aggregate_state: 'degraded', affected_resources: [{ status_page_resource_id: '77' }] } }] : [] });
    }
    return Response.json({ data: open ? [{ id: '6', attributes: { name: `${MESOSCALE_INTERNAL_SUMMARY} (resource 77)`, status: 'Started' } }] : [] });
  };
  return { writes, fetchImpl };
};

const late = () => envFor(200, { ok: true, stale: true, degraded: ['mesoscale.hrrr.stale'] });

test('late data opens a degraded report and an internal email incident', async () => {
  const api = fakeBetterStack();
  assert.equal(await runMesoscaleStatusSync({ env: late(), fetchImpl: api.fetchImpl }), 'late');
  assert.equal(api.writes.length, 2);
  assert.deepEqual(api.writes[0].body.affected_resources, [{ status_page_resource_id: '77', status: 'degraded' }]);
  assert.equal(api.writes[1].body.email, true);
});

test('late data with everything already open writes nothing', async () => {
  const api = fakeBetterStack({ open: true });
  await runMesoscaleStatusSync({ env: late(), fetchImpl: api.fetchImpl });
  assert.deepEqual(api.writes, []);
});

test('fresh data clears the degraded report and incident', async () => {
  const api = fakeBetterStack({ open: true });
  await runMesoscaleStatusSync({ env: envFor(200, { ok: true }), fetchImpl: api.fetchImpl });
  assert.equal(api.writes[0].body.message, MESOSCALE_RECOVERY_MESSAGE);
  assert.match(api.writes[1].pathname, /incidents\/6\/resolve$/);
});

test('a real outage opens nothing degraded and leaves downtime to the monitor', async () => {
  const api = fakeBetterStack();
  await runMesoscaleStatusSync({ env: envFor(503, { ok: false, failing: ['mesoscale.hrrr.quality'] }), fetchImpl: api.fetchImpl });
  assert.deepEqual(api.writes, []);
});
