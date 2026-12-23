'use strict';

const { setupExpressErrorHandler } = require('./sentry');
const { createHash, timingSafeEqual } = require('node:crypto');
const net = require('node:net');
const { createWriteFreezeMiddleware, isWriteFreezeEnabled } = require('./write-freeze');

const WORKER_CLIENT_IP_HEADER = 'x-gfc-worker-client-ip';
const WORKER_SECRET_HEADER = 'x-gfc-worker-secret';

/** True when the supplied value equals the configured secret, compared in constant time. */
const matchesSharedSecret = (expectedSecret, suppliedSecret) => {
  if (!expectedSecret) return false;
  // Hash both values so differing lengths still compare as equal-length digests.
  const digest = (value) => createHash('sha256').update(String(value || ''), 'utf8').digest();
  return timingSafeEqual(digest(expectedSecret), digest(suppliedSecret));
};

/** Returns the Worker-forwarded client IP when the request proves the shared secret, else null. */
const getTrustedWorkerClientIp = (req) => {
  const secret = process.env.PRODUCTION_WORKER_SHARED_SECRET || process.env.BETA_WORKER_SHARED_SECRET;
  if (!matchesSharedSecret(secret, req.get(WORKER_SECRET_HEADER))) return null;
  const clientIp = req.get(WORKER_CLIENT_IP_HEADER) || '';
  return net.isIP(clientIp) ? clientIp : null;
};

/** Uses a Worker-provided address only when the request proves it knows the shared secret. */
function trustBetaWorkerClientIp(req, _res, next) {
  const clientIp = getTrustedWorkerClientIp(req);
  if (clientIp) {
    Object.defineProperty(req, 'ip', { configurable: true, value: clientIp });
  }
  next();
}

/** Registers middleware and the hosted product routes. */
function configureApp(app, express) {
  const rateLimit = require('express-rate-limit');
  const { registerAccountLifecycleRoutes } = require('./account-lifecycle');
  const { registerBillingRoutes } = require('./billing');
  const { registerCapabilityRoutes } = require('./capabilities');
  const { registerCloudCycleRoutes } = require('./cloud-cycles');
  const { registerMetricsRoutes } = require('./metrics');
  const { registerSentryTunnelRoutes } = require('./sentry-tunnel');
  const { registerTstmIngestion, registerTstmRoutes } = require('./tstm');

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(trustBetaWorkerClientIp);
  // Cutover freeze: refuses mutations before any route, body parser or rate limiter runs.
  // Off by default, so behaviour is unchanged unless GFC_WRITE_FREEZE is set.
  app.use(createWriteFreezeMiddleware({ enabled: isWriteFreezeEnabled(process.env) }));

  app.get('/api/health', (_req, res) => res.set('Cache-Control', 'public, max-age=60').status(200).json({ ok: true }));

  registerSentryTunnelRoutes(app, express, rateLimit);
  registerBillingRoutes(app, express);
  registerMetricsRoutes(app, express);
  registerCapabilityRoutes(app);
  registerCloudCycleRoutes(app, express, rateLimit);
  registerTstmRoutes(app, express);
  registerTstmIngestion(app, express);
  registerAccountLifecycleRoutes(app, express);

  setupExpressErrorHandler(app);

  // Reject everything else quietly
  app.use((_req, res) => res.status(404).end());

  // Keep Express's default error response from exposing stack traces.
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = Number(error?.status || error?.statusCode);
    if (status >= 400 && status < 500) {
      return res.status(status).json({
        error: status === 413 ? 'Request body too large.' : 'Invalid request.',
      });
    }
    console.error('[analytics] request:error', error);
    return res.status(500).json({ error: 'Internal server error.' });
  });
}

module.exports = {
  configureApp,
  trustBetaWorkerClientIp,
};
