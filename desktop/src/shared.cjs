'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CHANNELS = Object.freeze(['stable', 'beta']);
const DEFAULT_CHANNEL = 'stable';
const RELEASES_BASE = 'https://github.com/WxboySuper/Graphical-Forecast-Creator/releases/download';
const DEFAULT_APP_ORIGIN = 'https://app.gfcweather.com';

/** Hosts that may open a sign-in popup (Firebase, Google, Clerk, Apple and our own domains). */
const POPUP_HOST_SUFFIXES = Object.freeze([
  'firebaseapp.com',
  'web.app',
  'google.com',
  'gfcweather.com',
  'clerk.accounts.dev',
  'clerk.com',
  'apple.com',
]);

/** Returns a known channel name, falling back to stable. */
const normalizeChannel = (value) => (CHANNELS.includes(value) ? value : DEFAULT_CHANNEL);

/** Each channel is one rolling GitHub release that holds only the newest installers and update metadata. */
const feedUrlForChannel = (channel) => `${RELEASES_BASE}/desktop-channel-${normalizeChannel(channel)}`;

/**
 * Maps a request path to a file inside `root`. Returns null when the path escapes `root`.
 * Paths without a file extension are app routes and fall back to index.html.
 */
const resolveAppFile = (root, pathname) => {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(root, relative || 'index.html');
  const rootWithSep = path.resolve(root) + path.sep;
  if (candidate !== path.resolve(root) && !candidate.startsWith(rootWithSep)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  if (path.extname(relative)) return null;
  return path.join(root, 'index.html');
};

/** Reads the channel the user picked last, or the channel this build ships on. */
const readChannel = (settingsFile, buildChannel) => {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).channel;
    if (CHANNELS.includes(saved)) return saved;
  } catch {
    // No settings yet, or the file is unreadable. Use the build default.
  }
  return normalizeChannel(buildChannel);
};

const writeChannel = (settingsFile, channel) => {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ channel: normalizeChannel(channel) }));
};

/** Chromium's user agent without the Electron and app tokens. Google refuses sign-in from embedded apps that show them. */
const cleanUserAgent = (userAgent) => userAgent.replace(/\s(?:Electron|gfc-desktop|graphical-forecast-creator|GraphicalForecastCreator)\/\S+/gi, '');

/** True for popup targets that belong to a sign-in flow. */
const isPopupAllowed = (value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  return POPUP_HOST_SUFFIXES.some((suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`));
};

/** The app is served from disk under its real origin. API, auth handler and other server paths stay on the network. */
const shouldServeLocally = (pathname) => !pathname.startsWith('/api/') && !pathname.startsWith('/__/');

/** Reads the app origin recorded at build time, falling back to production. */
const normalizeAppOrigin = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.origin : DEFAULT_APP_ORIGIN;
  } catch {
    return DEFAULT_APP_ORIGIN;
  }
};

module.exports = {
  CHANNELS,
  DEFAULT_APP_ORIGIN,
  cleanUserAgent,
  isPopupAllowed,
  normalizeAppOrigin,
  shouldServeLocally,
  feedUrlForChannel,
  normalizeChannel,
  readChannel,
  resolveAppFile,
  writeChannel,
};
