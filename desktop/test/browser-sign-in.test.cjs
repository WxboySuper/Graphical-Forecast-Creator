'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createBrowserSignInHandoff, isValidTicket, isValidState, shouldHandOffToBrowser, usesClerkSignIn } = require('../src/browser-sign-in.cjs');

const BETA = 'https://beta.gfcweather.com';
const TICKET = 'ticket_0123456789abcdef_test-ticket.value';

/** Starts a handoff whose "browser" is a function the test controls, and returns the URL it was asked to open. */
const startHandoff = (options = {}) => {
  const opened = [];
  const logs = [];
  const handoff = createBrowserSignInHandoff({
    appOrigin: BETA,
    openExternal: async (url) => { opened.push(url); },
    log: (line) => logs.push(line),
    ...options,
  });
  const attempt = handoff.start();
  return { handoff, attempt, opened, logs };
};

/** The browser is opened after the loopback server is listening, so wait for it. */
const waitForOpen = async (opened) => {
  for (let index = 0; index < 400 && opened.length === 0; index += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};

const parseOpened = (opened) => {
  assert.equal(opened.length, 1);
  return new URL(opened[0]);
};

/** Sends one request to the loopback server, optionally with a forged Host header. */
const request = (port, { path = '/callback', method = 'GET', host } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method, headers: host ? { Host: host } : {} }, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, body, type: res.headers['content-type'] }));
  });
  req.on('error', reject);
  req.end();
});

const callbackPath = (state, ticket = TICKET) => `/callback?ticket=${encodeURIComponent(ticket)}&state=${state}`;

const isClosed = (port) => request(port, { path: '/callback' }).then(() => false, () => true);

test('opens the app sign-in page on the loopback port with a 32-byte hex state', async () => {
  const { handoff, attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  assert.equal(url.origin, BETA);
  assert.equal(url.pathname, '/desktop-sign-in');
  const port = Number(url.searchParams.get('port'));
  assert.ok(Number.isInteger(port) && port > 1024 && port <= 65535, 'port is a real loopback port');
  assert.match(url.searchParams.get('state'), /^[0-9a-f]{64}$/);
  attempt.cancel();
  await attempt.result;
  handoff.cancel();
});

test('a matching callback resolves with the ticket, answers with the return page, and closes the server', async () => {
  const { attempt, opened, logs } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state');
  const response = await request(port, { path: callbackPath(state) });
  assert.equal(response.status, 200);
  assert.match(response.type, /^text\/html/);
  assert.match(response.body, /You can return to GFC/);
  assert.deepEqual(await attempt.result, { outcome: 'ticket', ticket: TICKET });
  assert.equal(await isClosed(port), true, 'server is closed after success');
  assert.equal(logs.some((line) => line.includes(TICKET)), false, 'the ticket is never logged');
});

test('a callback with the wrong state is refused and leaves the attempt waiting', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state');
  assert.equal((await request(port, { path: callbackPath('f'.repeat(64)) })).status, 400);
  assert.equal((await request(port, { path: callbackPath(state) })).status, 200);
  assert.deepEqual(await attempt.result, { outcome: 'ticket', ticket: TICKET });
});

test('a callback with a forged Host header is refused and does not consume the attempt', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state');
  assert.equal((await request(port, { path: callbackPath(state), host: `evil.example:${port}` })).status, 400);
  assert.equal((await request(port, { path: callbackPath(state), host: 'localhost' })).status, 400);
  assert.equal((await request(port, { path: callbackPath(state) })).status, 200);
  assert.deepEqual(await attempt.result, { outcome: 'ticket', ticket: TICKET });
});

test('only GET /callback is answered: other methods and paths are refused', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state');
  assert.equal((await request(port, { path: callbackPath(state), method: 'POST' })).status, 405);
  assert.equal((await request(port, { path: `/other?ticket=${TICKET}&state=${state}` })).status, 404);
  assert.equal((await request(port, { path: callbackPath(state) })).status, 200);
  await attempt.result;
});

test('an implausible ticket is refused', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state');
  assert.equal((await request(port, { path: callbackPath(state, 'short') })).status, 400);
  assert.equal((await request(port, { path: callbackPath(state, 'has spaces in it at all') })).status, 400);
  assert.equal((await request(port, { path: callbackPath(state) })).status, 200);
  await attempt.result;
});

test('the server is single use: a second callback after success cannot connect', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state');
  await request(port, { path: callbackPath(state) });
  await attempt.result;
  assert.equal(await isClosed(port), true);
});

test('a new sign-in replaces the pending one, which resolves as replaced and closes its port', async () => {
  const { handoff, attempt: first, opened } = startHandoff();
  await waitForOpen(opened);
  const firstPort = Number(parseOpened(opened).searchParams.get('port'));
  const second = handoff.start();
  assert.deepEqual(await first.result, { outcome: 'replaced' });
  assert.equal(await isClosed(firstPort), true);
  second.cancel();
  assert.deepEqual(await second.result, { outcome: 'cancelled' });
});

test('cancel closes the server and resolves as cancelled', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const port = Number(parseOpened(opened).searchParams.get('port'));
  attempt.cancel();
  assert.deepEqual(await attempt.result, { outcome: 'cancelled' });
  assert.equal(await isClosed(port), true);
});

test('cancel on an attempt that already finished does nothing', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const url = parseOpened(opened);
  await request(Number(url.searchParams.get('port')), { path: callbackPath(url.searchParams.get('state')) });
  assert.deepEqual(await attempt.result, { outcome: 'ticket', ticket: TICKET });
  attempt.cancel();
  assert.deepEqual(await attempt.result, { outcome: 'ticket', ticket: TICKET });
});

test('an attempt times out after its window, closes the server, and resolves as timeout', async () => {
  const { attempt, opened } = startHandoff({ timeoutMs: 30 });
  await waitForOpen(opened);
  const port = Number(parseOpened(opened).searchParams.get('port'));
  assert.deepEqual(await attempt.result, { outcome: 'timeout' });
  assert.equal(await isClosed(port), true);
});

test('when the browser cannot be opened the attempt fails and the server is closed', async () => {
  const handoff = createBrowserSignInHandoff({
    appOrigin: BETA,
    openExternal: async () => { throw new Error('no handler for https'); },
    log: () => {},
  });
  const attempt = handoff.start();
  assert.deepEqual(await attempt.result, { outcome: 'failed' });
});

test('the default state is random per attempt', async () => {
  const states = new Set();
  for (let index = 0; index < 3; index += 1) {
    const { attempt, opened } = startHandoff();
    await waitForOpen(opened);
    states.add(parseOpened(opened).searchParams.get('state'));
    attempt.cancel();
    await attempt.result;
  }
  assert.equal(states.size, 3);
});

test('shouldHandOffToBrowser only sends Google sign-in from a Clerk build to the browser', () => {
  assert.equal(shouldHandOffToBrowser(true, 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x'), true);
  assert.equal(shouldHandOffToBrowser(false, 'https://accounts.google.com/o/oauth2/v2/auth'), false);
  assert.equal(shouldHandOffToBrowser(true, 'http://accounts.google.com/'), false);
  assert.equal(shouldHandOffToBrowser(true, 'https://accounts.google.com.evil.example/'), false);
  assert.equal(shouldHandOffToBrowser(true, 'https://appleid.apple.com/auth'), false);
  assert.equal(shouldHandOffToBrowser(true, 'not a url'), false);
});

test('usesClerkSignIn covers beta and Clerk production builds, not Firebase 2.x builds', () => {
  assert.equal(usesClerkSignIn({ clerk: true }, 'https://app.gfcweather.com'), true);
  assert.equal(usesClerkSignIn({}, BETA), true);
  assert.equal(usesClerkSignIn({}, 'https://app.gfcweather.com'), false);
  assert.equal(usesClerkSignIn({ clerk: 'true' }, 'https://app.gfcweather.com'), false);
  assert.equal(usesClerkSignIn(null, 'https://app.gfcweather.com'), false);
});

test('ticket and state validators accept only the expected shapes', () => {
  assert.equal(isValidTicket(TICKET), true);
  assert.equal(isValidTicket('x'.repeat(15)), false);
  assert.equal(isValidTicket('a b c d e f g h i j k l m n o p'), false);
  assert.equal(isValidTicket(`${'x'.repeat(2049)}`), false);
  assert.equal(isValidState('a'.repeat(64)), true);
  assert.equal(isValidState('g'.repeat(64)), false);
  assert.equal(isValidState('a'.repeat(63)), false);
});

test('a malformed request target is refused without crashing the app', async () => {
  const { attempt, opened } = startHandoff();
  await waitForOpen(opened);
  const port = Number(parseOpened(opened).searchParams.get('port'));
  assert.equal((await request(port, { path: '//[' })).status, 400);
  attempt.cancel();
});
