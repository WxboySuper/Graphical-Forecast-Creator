'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { updateErrorMessage } = require('../src/update-errors.cjs');

const NO_UPDATE = 'No update is available on this channel yet.';
const NETWORK = 'Check your internet connection and try again.';
const GENERIC = 'Something went wrong while updating. Open Help > Open log folder for details.';

test('a 404 or a missing latest.yml reads as no update on this channel yet', () => {
  assert.equal(updateErrorMessage({ statusCode: 404, message: 'HttpError: 404 latest-linux.yml\nHeaders: {"x-debug": "secret"}' }), NO_UPDATE);
  assert.equal(updateErrorMessage(Object.assign(new Error('Cannot find channel "latest.yml" in the update feed'), {})), NO_UPDATE);
  assert.equal(updateErrorMessage(new Error('HttpError: 404 Not Found https://example.test/latest.yml')), NO_UPDATE);
});

test('network failures read as a connection problem', () => {
  assert.equal(updateErrorMessage(Object.assign(new Error('getaddrinfo ENOTFOUND github.com'), { code: 'ENOTFOUND' })), NETWORK);
  assert.equal(updateErrorMessage(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), NETWORK);
  assert.equal(updateErrorMessage(new Error('net::ERR_INTERNET_DISCONNECTED')), NETWORK);
  assert.equal(updateErrorMessage(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })), NETWORK);
});

test('anything else gets one generic sentence that never includes the raw error', () => {
  const raw = new Error('HttpError: 500 Internal Server Error\nHeaders: {"set-cookie": "a=b"}\n    at stack frames');
  raw.statusCode = 500;
  const message = updateErrorMessage(raw);
  assert.equal(message, GENERIC);
  assert.equal(message.includes('Headers'), false);
  assert.equal(message.includes('\n'), false);
});

test('a missing or non-error value still gets the generic sentence', () => {
  assert.equal(updateErrorMessage(undefined), GENERIC);
  assert.equal(updateErrorMessage('plain text'), GENERIC);
});

test('a 404 while downloading an update is not reported as being up to date', () => {
  const error = Object.assign(new Error('HttpError: 404 Not Found https://example.test/GFC-Setup-0.3.0.exe'), { statusCode: 404 });
  assert.equal(updateErrorMessage(error), GENERIC);
});
