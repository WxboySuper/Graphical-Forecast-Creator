'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isSignInTraffic, redact } = require('../src/diagnostics.cjs');

test('redact removes query strings, fragments, tokens and email addresses', () => {
  const out = redact('GET https://clerk.gfcweather.com/v1/client?__session=abc#ticket=def failed for a.b@example.com eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl');
  assert.equal(out, 'GET https://clerk.gfcweather.com/v1/client failed for [email] [token]');
});

test('redact strips the query of relative URLs and long opaque tokens', () => {
  assert.equal(redact('GET /api/me/bootstrap?code=abc123 failed'), 'GET /api/me/bootstrap failed');
  assert.equal(redact('load //host.example/path#secret'), 'load //host.example/path');
  assert.equal(redact(`key ${'a'.repeat(48)} rejected`), 'key [token] rejected');
});

test('redact keeps a message to one bounded line', () => {
  const out = redact(`first\nsecond ${'x '.repeat(600)}`);
  assert.ok(!out.includes('\n'));
  assert.ok(out.length <= 300);
});

test('isSignInTraffic covers Clerk, the auth hosts and the app origin server paths only', () => {
  const check = (value) => isSignInTraffic(new URL(value), 'https://beta.gfcweather.com', ['auth.example.com']);
  assert.equal(check('https://clerk.gfcweather.com/v1/client'), true);
  assert.equal(check('https://auth.example.com/token'), true);
  assert.equal(check('https://beta.gfcweather.com/api/me/bootstrap'), true);
  assert.equal(check('https://beta.gfcweather.com/__/auth/handler'), true);
  assert.equal(check('https://tiles.openfreemap.org/api/planet'), false);
});
