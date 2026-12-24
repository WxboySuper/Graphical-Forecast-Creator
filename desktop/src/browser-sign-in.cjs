'use strict';

const crypto = require('node:crypto');
const http = require('node:http');

/** The beta app's origin. Beta builds are always Clerk builds. */
const BETA_APP_ORIGIN = 'https://beta.gfcweather.com';
const FIVE_MINUTES_MS = 5 * 60 * 1000;
const STATE_BYTES = 32;
const CALLBACK_HOST = '127.0.0.1';
const TICKET_PATTERN = /^[A-Za-z0-9._~-]{16,2048}$/;
const STATE_PATTERN = /^[0-9a-f]{64}$/;

const RETURN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Graphical Forecast Creator</title></head>
<body style="font-family:system-ui,sans-serif;background:#0b1220;color:#e4e4e4;display:grid;place-items:center;min-height:100vh;margin:0">
<main style="text-align:center"><h1 style="font-size:1.5rem">You can return to GFC</h1>
<p>Your sign-in is finished. You can close this tab.</p></main></body></html>`;

/** True for a ticket-shaped value. The ticket is only checked for shape here; Clerk checks it when it is redeemed. */
const isValidTicket = (value) => typeof value === 'string' && TICKET_PATTERN.test(value);

/** True for the 32-byte state, written as 64 lowercase hex characters. */
const isValidState = (value) => typeof value === 'string' && STATE_PATTERN.test(value);

const isGoogleSignInUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'accounts.google.com';
  } catch {
    return false;
  }
};

/**
 * True for a build whose web app signs in with Clerk: beta, and v3 production. Those have the /desktop-sign-in page and
 * keep the session in cookies. The 2.x production app signs in with Firebase, inside the app.
 */
const usesClerkSignIn = (buildInfo, appOrigin) => buildInfo?.clerk === true || appOrigin === BETA_APP_ORIGIN;

/** True when a navigation or popup to Google should leave the app and continue in the default browser. */
const shouldHandOffToBrowser = (clerkBuild, value) => clerkBuild && isGoogleSignInUrl(value);

const constantTimeEqual = (presented, expected) => {
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Runs the browser sign-in handoff. Each start() binds a loopback server on a random port, opens the app's sign-in
 * page in the default browser, and waits for one GET /callback that carries the matching state and a ticket.
 * Only one attempt is pending at a time. Every attempt ends once: with a ticket, cancelled, replaced, timed out or
 * failed. The ticket and state are never logged.
 */
const createBrowserSignInHandoff = ({
  appOrigin,
  openExternal,
  log = () => {},
  timeoutMs = FIVE_MINUTES_MS,
  randomBytes = crypto.randomBytes,
  createServer = http.createServer,
}) => {
  let pending = null;

  const openAttempt = () => {
    const state = randomBytes(STATE_BYTES).toString('hex');
    let settle;
    const result = new Promise((resolve) => { settle = resolve; });
    const attempt = { result, finish: null };
    let done = false;
    let timer = null;
    let port = 0;

    const finish = (outcome) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (pending === attempt) pending = null;
      if (server) {
        server.close();
        server.closeIdleConnections?.();
      }
      settle(outcome);
    };
    attempt.finish = finish;

    const reply = (res, status, body) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
      res.end(body);
    };

    const handleRequest = (req, res) => {
      if (done) return reply(res, 410, 'This sign-in has ended. Start it again from GFC.');
      if (req.headers.host !== `${CALLBACK_HOST}:${port}`) return reply(res, 400, 'Bad request.');
      if (req.method !== 'GET') return reply(res, 405, 'Method not allowed.');
      let url;
      try {
        url = new URL(req.url, `http://${CALLBACK_HOST}`);
      } catch {
        return reply(res, 400, 'Bad request.');
      }
      if (url.pathname !== '/callback') return reply(res, 404, 'Not found.');
      if (!constantTimeEqual(url.searchParams.get('state') ?? '', state)) {
        return reply(res, 400, 'This sign-in link is no longer valid. Start the sign-in again from GFC.');
      }
      const ticket = url.searchParams.get('ticket') ?? '';
      if (!isValidTicket(ticket)) return reply(res, 400, 'This sign-in link is incomplete. Start the sign-in again from GFC.');
      log('browser sign-in returned to the app');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
      // Close only after the page has been written, so the browser gets its reply.
      res.end(RETURN_PAGE, () => finish({ outcome: 'ticket', ticket }));
    };

    const server = createServer(handleRequest);
    server.on('error', (error) => log(`browser sign-in listener error: ${error && error.code}`));

    void (async () => {
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(0, CALLBACK_HOST, resolve);
        });
        if (done) {
          server.close();
          return;
        }
        port = server.address().port;
        timer = setTimeout(() => finish({ outcome: 'timeout' }), timeoutMs);
        log('browser sign-in started');
        await openExternal(`${appOrigin}/desktop-sign-in?port=${port}&state=${state}`);
      } catch {
        // The URL can carry the state, so the failure is logged without it.
        log('browser sign-in could not open the browser');
        finish({ outcome: 'failed' });
      }
    })();

    return attempt;
  };

  const start = () => {
    if (pending) pending.finish({ outcome: 'replaced' });
    const attempt = openAttempt();
    pending = attempt;
    return { result: attempt.result, cancel: () => attempt.finish({ outcome: 'cancelled' }) };
  };

  return {
    start,
    cancel: () => {
      if (pending) pending.finish({ outcome: 'cancelled' });
    },
  };
};

module.exports = {
  BETA_APP_ORIGIN,
  createBrowserSignInHandoff,
  isValidState,
  isValidTicket,
  shouldHandOffToBrowser,
  usesClerkSignIn,
};
