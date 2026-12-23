'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  WRITE_FREEZE_ENV,
  createWriteFreezeMiddleware,
  isWriteFreezeEnabled,
} = require('./write-freeze');

const fakeResponse = () => {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.status = (code) => { res.statusCode = code; return res; };
  res.set = (name, value) => { res.headers[name.toLowerCase()] = value; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
};

const run = (middleware, method, path) => {
  const req = { method, path };
  const res = fakeResponse();
  let nextCalled = false;
  middleware(req, res, () => { nextCalled = true; });
  return { res, nextCalled };
};

test('the freeze is off unless the switch is explicitly enabled', () => {
  assert.equal(WRITE_FREEZE_ENV, 'GFC_WRITE_FREEZE');
  assert.equal(isWriteFreezeEnabled({}), false);
  assert.equal(isWriteFreezeEnabled({ GFC_WRITE_FREEZE: '' }), false);
  assert.equal(isWriteFreezeEnabled({ GFC_WRITE_FREEZE: 'false' }), false);
  assert.equal(isWriteFreezeEnabled({ GFC_WRITE_FREEZE: '0' }), false);
  assert.equal(isWriteFreezeEnabled({ GFC_WRITE_FREEZE: 'ture' }), false);
});

test('accepts the common truthy spellings of the switch', () => {
  for (const value of ['1', 'true', 'TRUE', ' on ', 'yes']) {
    assert.equal(isWriteFreezeEnabled({ GFC_WRITE_FREEZE: value }), true, value);
  }
});

test('with the switch off every request passes through untouched', () => {
  const middleware = createWriteFreezeMiddleware({ enabled: false });
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const { res, nextCalled } = run(middleware, method, '/api/cloud-cycles');
    assert.equal(nextCalled, true, method);
    assert.equal(res.body, undefined, method);
    assert.equal(res.statusCode, 200, method);
  }
});

test('with the switch on, mutations get a 503 with a clear message and never reach a route', () => {
  const middleware = createWriteFreezeMiddleware({ enabled: true });
  for (const [method, path] of [
    ['POST', '/api/cloud-cycles'],
    ['PUT', '/api/cloud-cycles/abc'],
    ['PATCH', '/api/cloud-cycles/abc'],
    ['DELETE', '/api/cloud-cycles/abc'],
    ['POST', '/api/billing/checkout'],
    ['POST', '/api/billing/portal'],
    ['POST', '/api/account/delete'],
    ['POST', '/api/metrics/event'],
  ]) {
    const { res, nextCalled } = run(middleware, method, path);
    assert.equal(nextCalled, false, `${method} ${path} must not reach its route`);
    assert.equal(res.statusCode, 503, `${method} ${path}`);
    assert.equal(res.body.code, 'write_freeze', `${method} ${path}`);
    assert.match(res.body.error, /frozen/i);
    assert.match(res.body.error, /reads still work/i);
    assert.equal(res.headers['retry-after'], '300', `${method} ${path}`);
  }
});

test('with the switch on, reads keep working', () => {
  const middleware = createWriteFreezeMiddleware({ enabled: true });
  for (const [method, path] of [
    ['GET', '/api/cloud-cycles'],
    ['HEAD', '/api/cloud-cycles'],
    ['GET', '/api/billing/config'],
    ['GET', '/api/admin/metrics'],
    ['GET', '/api/health'],
  ]) {
    const { res, nextCalled } = run(middleware, method, path);
    assert.equal(nextCalled, true, `${method} ${path}`);
    assert.equal(res.body, undefined, `${method} ${path}`);
  }
});

test('the Stripe webhook is refused with 503 so Stripe keeps the event and retries it', () => {
  const middleware = createWriteFreezeMiddleware({ enabled: true });
  const { res, nextCalled } = run(middleware, 'POST', '/api/billing/webhook');
  assert.equal(nextCalled, false, 'the webhook handler must not process events during the freeze');
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'write_freeze');
  assert.match(res.body.error, /Stripe will retry/i);
  assert.equal(res.headers['retry-after'], '300');
});

test('the Sentry tunnel stays open because it stores no product data', () => {
  const middleware = createWriteFreezeMiddleware({ enabled: true });
  const { nextCalled, res } = run(middleware, 'POST', '/api/sentry-tunnel');
  assert.equal(nextCalled, true);
  assert.equal(res.body, undefined);
});
