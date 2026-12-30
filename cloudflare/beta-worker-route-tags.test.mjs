import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { betaApiRouteTags } from './beta-worker-route-tags.mjs';

test('literal routes are tagged with their method and pattern', () => {
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/billing/config'), { route: 'GET /api/billing/config', health_check: 'no' });
  assert.deepStrictEqual(betaApiRouteTags('POST', '/api/sentry-tunnel'), { route: 'POST /api/sentry-tunnel', health_check: 'no' });
});

test('ID and record routes are tagged with the pattern, never the ID', () => {
  assert.equal(betaApiRouteTags('DELETE', '/api/cloud-cycles/abc-123-secret').route, 'DELETE /api/cloud-cycles/:id');
  assert.equal(betaApiRouteTags('PATCH', '/api/custom-products/prod_9').route, 'PATCH /api/custom-products/:id');
  assert.equal(betaApiRouteTags('DELETE', '/api/workflow-awareness/cycle-7').route, 'DELETE /api/workflow-awareness/:id');
  assert.equal(betaApiRouteTags('GET', '/api/forecasts/user-forecast-id').route, 'GET /api/forecasts/:id');
  assert.equal(betaApiRouteTags('GET', '/api/verifications/v-1').route, 'GET /api/verifications/:id');
});

test('share routes are tagged with stable patterns, never link IDs', () => {
  assert.equal(betaApiRouteTags('POST', '/api/share-links').route, 'POST /api/share-links');
  assert.equal(betaApiRouteTags('GET', '/api/share-links').route, 'GET /api/share-links');
  assert.equal(betaApiRouteTags('DELETE', '/api/share-links/secret-id').route, 'DELETE /api/share-links/:id');
  assert.equal(betaApiRouteTags('POST', '/api/admin/share-links/disable').route, 'POST /api/admin/share-links/disable');
  assert.equal(betaApiRouteTags('GET', '/api/shares/secret-id').route, 'GET /api/shares/:id');
  assert.equal(betaApiRouteTags('POST', '/api/shares/secret-id/report').route, 'POST /api/shares/:id/report');
});

test('only GET uptime routes are flagged as health checks', () => {
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/health'), { route: 'GET /api/health', health_check: 'yes' });
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/app-health'), { route: 'GET /api/app-health', health_check: 'yes' });
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/tstm/health'), { route: 'GET /api/tstm/health', health_check: 'yes' });
  assert.equal(betaApiRouteTags('POST', '/api/health').health_check, 'no');
  assert.equal(betaApiRouteTags('GET', '/api/tstm/latest').health_check, 'no');
});

test('unmatched paths share one fixed value and unknown methods collapse to OTHER', () => {
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/probe-7f3a/anything'), { route: 'unknown', health_check: 'no' });
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/health/'), { route: 'unknown', health_check: 'no' });
  assert.deepStrictEqual(betaApiRouteTags('GET', '/api/cloud-cycles/a/b'), { route: 'unknown', health_check: 'no' });
  assert.equal(betaApiRouteTags('PROPFIND', '/api/me/bootstrap').route, 'OTHER /api/me/bootstrap');
});

test('every literal /api route the beta Worker dispatches has a route label', async () => {
  const sources = await Promise.all([
    'beta-clerk-d1-worker.mjs',
    'share-links.mjs',
    'share-link-reports.mjs',
  ].map((file) => readFile(new URL(`./${file}`, import.meta.url), 'utf8')));
  // Matches bare paths and the "METHOD /api/..." keys of the route tables.
  const literals = [...new Set(sources.flatMap((source) => [...source.matchAll(/'(?:(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) )?(\/api\/[^'\s]*)'/g)].map((match) => match[1])))];
  assert.ok(literals.length >= 25, `the Worker route sources should expose their literal API routes, found ${literals.length}`);
  for (const path of literals) {
    assert.notEqual(betaApiRouteTags('GET', path).route, 'unknown', `${path} needs a route pattern in beta-worker-route-tags.mjs`);
  }
});
