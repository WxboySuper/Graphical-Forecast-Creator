// Manual local smoke test. Starts a stub API origin and `wrangler dev`, then
// checks page redirects, byte-for-byte API forwarding, and gone mode over
// real HTTP. Run with: node cloudflare/legacy-redirect-worker.smoke.mjs
// This file name keeps it out of the node --test cloudflare/*.test.mjs glob.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const PRODUCTION_HOST = 'gfc.weatherboysuper.com';
const BETA_HOST = 'beta-gfc.weatherboysuper.com';
const READY_TIMEOUT_MS = 120_000;

/** Finds a free loopback port by binding port zero and releasing it. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/** Sends one HTTP request with an explicit Host header and collects the response. */
const call = ({ port, hostHeader, method = 'GET', path, headers = {}, body }) =>
  new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method, path, headers: { host: hostHeader, ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.once('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });

/** Starts the stub API origin and records the last request it received. */
const startStubOrigin = async () => {
  const received = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ stub: true, path: req.url }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, received, port: server.address().port };
};

/** Stops the wrangler dev process tree on Windows and POSIX alike. */
const stopChild = (child) => {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
};

const stub = await startStubOrigin();
const wranglerPort = await freePort();
let child;
let childOutput = '';

try {
  const command = [
    'pnpm dlx wrangler@4 dev',
    '--config cloudflare/wrangler.legacy-redirect.jsonc',
    '--local --ip 127.0.0.1',
    `--port ${wranglerPort}`,
    `--var LEGACY_PRODUCTION_API_ORIGIN:http://127.0.0.1:${stub.port}`,
    '--var LEGACY_BETA_API_MODE:gone',
  ].join(' ');
  child = spawn(command, {
    shell: true,
    detached: process.platform !== 'win32',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  child.stdout.on('data', (chunk) => { childOutput += chunk; });
  child.stderr.on('data', (chunk) => { childOutput += chunk; });

  const readyDeadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`wrangler dev exited early:\n${childOutput.slice(-2000)}`);
    try {
      const probe = await call({ port: wranglerPort, hostHeader: PRODUCTION_HOST, path: '/forecast' });
      if (probe.status === 308) break;
    } catch {
      // Not listening yet. Keep polling until the deadline.
    }
    if (Date.now() > readyDeadline) throw new Error(`wrangler dev not ready in time:\n${childOutput.slice(-2000)}`);
    await delay(1000);
  }
  console.log('wrangler dev is ready');

  const page = await call({ port: wranglerPort, hostHeader: PRODUCTION_HOST, path: '/forecast/workspace?day=2' });
  assert.equal(page.status, 308);
  assert.equal(page.headers.location, 'https://app.gfcweather.com/forecast/workspace?day=2');
  console.log('PASS production page redirect');

  const betaPage = await call({ port: wranglerPort, hostHeader: BETA_HOST, path: '/forecast?day=1' });
  assert.equal(betaPage.status, 308);
  assert.equal(betaPage.headers.location, 'https://beta.gfcweather.com/forecast?day=1');
  console.log('PASS beta page redirect');

  const payload = '{"id":  "evt_1", "type":"invoice.paid"}';
  const webhook = await call({
    port: wranglerPort,
    hostHeader: PRODUCTION_HOST,
    method: 'POST',
    path: '/api/billing/webhook',
    headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=abc' },
    body: payload,
  });
  assert.equal(webhook.status, 200);
  assert.deepEqual(JSON.parse(webhook.body), { stub: true, path: '/api/billing/webhook' });
  assert.equal(stub.received.at(-1).body.toString('utf8'), payload);
  assert.equal(stub.received.at(-1).headers['stripe-signature'], 't=1,v1=abc');
  console.log('PASS webhook body forwarded byte for byte');

  const envelope = '{"event_id":"abc"}\n{"type":"event"}\n{}\n';
  const tunnel = await call({
    port: wranglerPort,
    hostHeader: PRODUCTION_HOST,
    method: 'POST',
    path: '/api/sentry-tunnel',
    headers: { 'content-type': 'application/x-sentry-envelope' },
    body: envelope,
  });
  assert.equal(tunnel.status, 200);
  assert.equal(stub.received.at(-1).body.toString('utf8'), envelope);
  console.log('PASS Sentry tunnel POST forwarded');

  const gone = await call({ port: wranglerPort, hostHeader: BETA_HOST, path: '/api/capabilities/status' });
  assert.equal(gone.status, 410);
  assert.deepEqual(JSON.parse(gone.body), { error: 'The API is no longer available on this hostname.' });
  console.log('PASS beta gone mode answers 410');

  console.log('SMOKE PASS');
} catch (error) {
  console.error('SMOKE FAIL');
  console.error(error);
  if (childOutput) console.error(`wrangler output tail:\n${childOutput.slice(-2000)}`);
  process.exitCode = 1;
} finally {
  stopChild(child);
  stub.server.close();
}
