'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  canSelfUpdate,
  channelForBuild,
  cleanUserAgent,
  feedUrlForChannel,
  isAllowedPermission,
  isPopupAllowed,
  normalizeAppOrigin,
  normalizeChannel,
  readChannel,
  restoreAppReferrer,
  resolveAppFile,
  shouldServeLocally,
  writeChannel,
} = require('../src/shared.cjs');

const tempDirs = [];
test.after(() => tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gfc-desktop-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'assets'));
  fs.writeFileSync(path.join(root, 'index.html'), '<html></html>');
  fs.writeFileSync(path.join(root, 'assets', 'app.js'), '1');
  return root;
};

test('Store (MSIX/appx) packages never self-update, and macOS builds still do not', () => {
  // Microsoft Store and sideloaded MSIX installs are updated by the package system, not electron-updater.
  assert.equal(canSelfUpdate({ platform: 'win32', windowsStore: true }), false);
  assert.equal(canSelfUpdate({ platform: 'win32', windowsStore: false }), true);
  assert.equal(canSelfUpdate({ platform: 'win32', windowsStore: undefined }), true);
  assert.equal(canSelfUpdate({ platform: 'linux', windowsStore: undefined }), true);
  assert.equal(canSelfUpdate({ platform: 'darwin', windowsStore: undefined }), false);
});

test('each channel has its own rolling release feed', () => {
  assert.match(feedUrlForChannel('stable'), /desktop-channel-stable$/);
  assert.match(feedUrlForChannel('beta'), /desktop-channel-beta$/);
  assert.equal(normalizeChannel('nightly'), 'stable');
});

test('serves real files and falls back to index.html for app routes', () => {
  const root = makeRoot();
  assert.equal(resolveAppFile(root, '/assets/app.js'), path.join(root, 'assets', 'app.js'));
  assert.equal(resolveAppFile(root, '/'), path.join(root, 'index.html'));
  assert.equal(resolveAppFile(root, '/forecast'), path.join(root, 'index.html'));
});

test('missing assets return null instead of index.html', () => {
  assert.equal(resolveAppFile(makeRoot(), '/assets/missing.js'), null);
});

test('rejects paths that leave the app folder', () => {
  const root = makeRoot();
  assert.equal(resolveAppFile(root, '/../secret.txt'), null);
  assert.equal(resolveAppFile(root, '/%2e%2e/%2e%2e/secret.txt'), null);
  assert.equal(resolveAppFile(root, '/%E0%A4%A'), null);
});

test('remembers the chosen channel and falls back to the build default', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gfc-settings-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'settings.json');
  assert.equal(readChannel(file, 'beta'), 'beta');
  writeChannel(file, 'stable');
  assert.equal(readChannel(file, 'beta'), 'stable');
});

test('a prerelease build stays on beta, even when stable was saved', () => {
  assert.equal(channelForBuild('3.0.0-beta.83', 'stable'), 'beta');
  assert.equal(channelForBuild('3.0.0-beta.83', 'beta'), 'beta');
  assert.equal(feedUrlForChannel(channelForBuild('3.0.0-beta.83', 'stable')), feedUrlForChannel('beta'));
});

test('a stable build keeps the channel the user chose', () => {
  assert.equal(channelForBuild('3.0.0', 'stable'), 'stable');
  assert.equal(channelForBuild('3.0.0', 'beta'), 'beta');
  assert.equal(channelForBuild('3.0.0', 'nightly'), 'stable');
});

test('strips the Electron tokens from the user agent', () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) gfc-desktop/0.1.1 GraphicalForecastCreator/0.1.1 Chrome/146.0.0.0 Electron/45.8.2 Safari/537.36';
  assert.equal(cleanUserAgent(ua), 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36');
});

test('the app grants only clipboard writes and fullscreen, and only to its own origin', () => {
  const app = 'https://app.gfcweather.com';
  assert.equal(isAllowedPermission('clipboard-sanitized-write', `${app}/forecast`, app), true);
  assert.equal(isAllowedPermission('fullscreen', app, app), true, 'the permission check passes a bare origin');
  for (const permission of ['notifications', 'geolocation', 'media', 'clipboard-read', 'midi', 'pointerLock']) {
    assert.equal(isAllowedPermission(permission, app, app), false, `${permission} is refused`);
  }
  assert.equal(isAllowedPermission('fullscreen', 'https://accounts.google.com', app), false, 'a sign-in page is not the app');
  assert.equal(isAllowedPermission('fullscreen', 'https://app.gfcweather.com.evil.example', app), false);
  assert.equal(isAllowedPermission('fullscreen', 'http://app.gfcweather.com', app), false);
  assert.equal(isAllowedPermission('clipboard-sanitized-write', 'https://evil.example', app), false);
  assert.equal(isAllowedPermission('fullscreen', undefined, app), false, 'a request without an origin is refused');
});

test('only sign-in hosts may open a popup', () => {
  assert.equal(isPopupAllowed('https://accounts.google.com/o/oauth2/auth'), true);
  assert.equal(isPopupAllowed('https://app.gfcweather.com/__/auth/handler'), true);
  assert.equal(isPopupAllowed('https://clerk.gfcweather.com/v1/client'), true);
  assert.equal(isPopupAllowed('https://some-project.firebaseapp.com/__/auth/handler'), false);
  assert.equal(isPopupAllowed('https://some-project.firebaseapp.com/__/auth/handler', ['some-project.firebaseapp.com']), true);
  assert.equal(isPopupAllowed('https://some-project.firebaseapp.com/x', ['Some-Project.firebaseapp.com']), true);
  assert.equal(isPopupAllowed('http://accounts.google.com/'), false);
  assert.equal(isPopupAllowed('https://evilgoogle.com/'), false);
  assert.equal(isPopupAllowed('https://accounts.google.com.evil.example/'), false);
  assert.equal(isPopupAllowed('https://maps.google.com/'), false);
  assert.equal(isPopupAllowed('not a url'), false);
});

test('API and auth handler paths are never served from disk', () => {
  assert.equal(shouldServeLocally('/api/cloud-cycles'), false);
  assert.equal(shouldServeLocally('/__/auth/handler'), false);
  assert.equal(shouldServeLocally('/assets/app.js'), true);
  assert.equal(shouldServeLocally('/'), true);
});

test('app origin falls back to production unless it is a valid https origin', () => {
  assert.equal(normalizeAppOrigin('https://beta.gfcweather.com/x'), 'https://beta.gfcweather.com');
  assert.equal(normalizeAppOrigin('http://beta.gfcweather.com'), 'https://app.gfcweather.com');
  assert.equal(normalizeAppOrigin(undefined), 'https://app.gfcweather.com');
});

test('the app page keeps its Origin on Clerk requests, so session tokens carry the party the Worker checks', () => {
  const { restoreAppOrigin } = require('../src/shared.cjs');
  const app = 'https://beta.gfcweather.com';
  const hosts = ['clerk.gfcweather.com'];
  const send = (url, referrer) => {
    const request = { url, referrer, headers: new Headers() };
    restoreAppOrigin(request, app, hosts);
    return request.headers.get('origin');
  };
  assert.equal(send('https://clerk.gfcweather.com/v1/client', `${app}/account`), app);
  assert.equal(send('https://clerk.gfcweather.com/v1/client', 'https://evil.example/'), null);
  assert.equal(send('https://clerk.gfcweather.com/v1/client', ''), null);
  assert.equal(send('https://example.com/', `${app}/account`), null);
});

const request = (url, referrer, headers = {}) => ({ url, referrer, headers: new Headers(headers) });

test('requests from the app page keep their Referer, which OpenStreetMap tiles require', () => {
  const app = 'https://beta.gfcweather.com';
  const tile = request('https://tile.openstreetmap.org/4/3/5.png', `${app}/monitor?private=1`);
  restoreAppReferrer(tile, app);
  assert.equal(tile.headers.get('referer'), `${app}/`);

  const own = request(`${app}/api/thing`, `${app}/monitor`);
  restoreAppReferrer(own, app);
  assert.equal(own.headers.get('referer'), `${app}/monitor`);
});

test('no Referer is added for other pages, insecure targets or requests without one', () => {
  const app = 'https://beta.gfcweather.com';
  for (const value of [
    request('https://tile.openstreetmap.org/1.png', 'https://accounts.google.com/'),
    request('https://tile.openstreetmap.org/1.png', ''),
    request('http://tile.openstreetmap.org/1.png', `${app}/`),
  ]) {
    restoreAppReferrer(value, app);
    assert.equal(value.headers.get('referer'), null);
  }
});
