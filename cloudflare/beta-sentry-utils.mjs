const parseSentryDsn = (value) => {
  if (typeof value !== 'string') return null;
  // Same region rule as server/sentry-tunnel.js: an optional two-letter region (for example .de), nothing else.
  // Restrict forwarding to Sentry's hosted ingest domains to prevent arbitrary DSNs becoming an SSRF proxy.
  const match = value.trim().match(/^https:\/\/(?:([^@/]+)@)?(o\d+\.ingest(?:\.[a-z]{2})?\.sentry\.io)\/(\d+)\/?$/iu);
  if (!match) return null;
  const rawPublicKey = match[1]?.split(':')[0] || null;
  const publicKey = rawPublicKey && /^[A-Za-z0-9_-]+$/.test(rawPublicKey) ? rawPublicKey : null;
  return { host: match[2].toLowerCase(), projectId: match[3], publicKey };
};

const parseSentryEnvelopeDsn = (envelope) => {
  const firstLine = new TextDecoder().decode(envelope).split('\n').find((line) => line.trim());
  if (!firstLine) return null;
  try { return parseSentryDsn(JSON.parse(firstLine)?.dsn); } catch { return null; }
};

export { parseSentryDsn, parseSentryEnvelopeDsn };
