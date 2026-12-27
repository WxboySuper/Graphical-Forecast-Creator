'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CHANNELS = Object.freeze(['stable', 'beta']);
const DEFAULT_CHANNEL = 'stable';
const RELEASES_BASE = 'https://github.com/WxboySuper/Graphical-Forecast-Creator/releases/download';
const DEFAULT_APP_ORIGIN = 'https://app.gfcweather.com';

/** Sign-in hosts that are always allowed. Build info adds the Firebase auth domain and the Clerk frontend host. */
const POPUP_EXACT_HOSTS = Object.freeze(['accounts.google.com', 'appleid.apple.com']);
/** Our own domains, including subdomains. */
const POPUP_HOST_SUFFIXES = Object.freeze(['gfcweather.com']);

/** Returns a known channel name, falling back to stable. */
const normalizeChannel = (value) => (CHANNELS.includes(value) ? value : DEFAULT_CHANNEL);

/** Each channel is one rolling GitHub release that holds only the newest installers and update metadata. */
const feedUrlForChannel = (channel) => `${RELEASES_BASE}/desktop-channel-${normalizeChannel(channel)}`;

/** The only browser permissions the app uses. Everything else is refused. */
const APP_PERMISSIONS = Object.freeze(['clipboard-sanitized-write', 'fullscreen']);

/**
 * True when `permission` may be granted to a request from `requestingUrl` (a URL or a bare origin) on the app origin.
 * Sign-in pages and look-alike hosts are refused.
 */
const isAllowedPermission = (permission, requestingUrl, appOrigin) => {
  if (!APP_PERMISSIONS.includes(permission)) return false;
  try {
    return new URL(requestingUrl).origin === appOrigin;
  } catch {
    return false;
  }
};

/** The channel every prerelease build uses. */
const PRERELEASE_CHANNEL = 'beta';

/** Beta builds carry a suffix, such as 3.0.0-beta.83. Stable builds have plain X.Y.Z versions. */
const isPrereleaseVersion = (version) => String(version).includes('-');

/**
 * The channel a build really uses. A prerelease build always uses beta, whatever channel was saved.
 * Stable builds keep the channel the user chose.
 */
const channelForBuild = (version, channel) => (isPrereleaseVersion(version) ? PRERELEASE_CHANNEL : normalizeChannel(channel));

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

/**
 * Requests re-sent through the protocol handler lose their Origin header. Clerk then issues session tokens without
 * an authorized party (azp), which the Worker rejects. Put it back for Clerk calls made by the app's own page.
 */
const restoreAppOrigin = (request, appOrigin, authHosts) => {
  let host;
  let from;
  try {
    host = new URL(request.url).hostname;
    from = new URL(request.referrer).origin;
  } catch {
    return;
  }
  if (from === appOrigin && authHosts.includes(host) && !request.headers.has('origin')) request.headers.set('origin', appOrigin);
};

/**
 * The protocol handler also drops the Referer header, and OpenStreetMap refuses map tiles without one. Restore it
 * for the app's own page, trimmed to the origin for other sites as the web app's referrer policy does.
 */
const restoreAppReferrer = (request, appOrigin) => {
  let target;
  let from;
  try {
    target = new URL(request.url);
    from = new URL(request.referrer);
  } catch {
    return;
  }
  if (target.protocol !== 'https:' || from.origin !== appOrigin || request.headers.has('referer')) return;
  request.headers.set('referer', target.origin === appOrigin ? from.href : `${appOrigin}/`);
};

/** True for sign-in pages the app may open or navigate to. `extraHosts` are exact hosts recorded at build time. */
const isPopupAllowed = (value, extraHosts = []) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (POPUP_EXACT_HOSTS.includes(url.hostname) || extraHosts.some((host) => host.toLowerCase() === url.hostname)) return true;
  return POPUP_HOST_SUFFIXES.some((suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`));
};

/** The app is served from disk under its real origin. API, auth handler and other server paths stay on the network. */
const shouldServeLocally = (pathname) => !pathname.startsWith('/api/') && !pathname.startsWith('/__/');

/**
 * True when electron-updater may check and install updates. macOS test builds are unsigned, and Store (MSIX/appx)
 * packages are updated by the package system, so both turn the updater and the channel menu off.
 * `windowsStore` is Electron's process.windowsStore, which is true inside an appx package.
 */
const canSelfUpdate = ({ platform, windowsStore }) => platform !== 'darwin' && !windowsStore;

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
  canSelfUpdate,
  channelForBuild,
  cleanUserAgent,
  isAllowedPermission,
  isPopupAllowed,
  isPrereleaseVersion,
  normalizeAppOrigin,
  restoreAppOrigin,
  restoreAppReferrer,
  shouldServeLocally,
  feedUrlForChannel,
  normalizeChannel,
  readChannel,
  resolveAppFile,
  writeChannel,
};
