'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, net, protocol, shell } = require('electron');
const { DEFAULT_API_ORIGIN, readChannel, resolveAppFile, writeChannel } = require('./shared.cjs');
const { checkForUpdates, initUpdater, stopUpdater, switchChannel } = require('./updater.cjs');

const SCHEME = 'gfc';
const APP_ORIGIN = `${SCHEME}://app`;
const API_ORIGIN = process.env.GFC_API_ORIGIN || DEFAULT_API_ORIGIN;

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const webRoot = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web');
const buildInfoFile = app.isPackaged ? path.join(process.resourcesPath, 'build-info.json') : path.join(__dirname, '..', 'build-info.json');

const iconFile = app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(__dirname, '..', 'build', 'icon.png');

const readBuildInfo = () => {
  try {
    return JSON.parse(fs.readFileSync(buildInfoFile, 'utf8'));
  } catch {
    return { channel: 'stable', webRef: 'unknown', webVersion: 'unknown' };
  }
};

const buildInfo = readBuildInfo();
const settingsFile = () => path.join(app.getPath('userData'), 'desktop-settings.json');
const logFile = () => path.join(app.getPath('userData'), 'desktop.log');

const log = (message) => {
  try {
    fs.appendFileSync(logFile(), `${new Date().toISOString()} ${message}\n`);
  } catch {
    // Logging must never break the app.
  }
};

let mainWindow = null;

/** Forwards /api calls from the app to the hosted API. The app's relative URLs keep working unchanged. */
const proxyApi = (request, url) => {
  const target = new URL(`${url.pathname}${url.search}`, API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.set('origin', API_ORIGIN);
  headers.delete('referer');
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return net.fetch(target.toString(), {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    duplex: hasBody ? 'half' : undefined,
    redirect: 'manual',
  });
};

const handleAppRequest = async (request) => {
  try {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return await proxyApi(request, url);
    const file = resolveAppFile(webRoot, url.pathname);
    if (!file) return new Response('Not found', { status: 404 });
    return await net.fetch(pathToFileURL(file).toString());
  } catch (error) {
    log(`request failed ${request.url}: ${error && error.message}`);
    return new Response('Desktop shell error', { status: 500 });
  }
};

const isAppUrl = (value) => value.startsWith(`${APP_ORIGIN}/`) || value === APP_ORIGIN;

const openExternalIfSafe = (value) => {
  try {
    const { protocol: scheme } = new URL(value);
    if (scheme === 'https:' || scheme === 'http:' || scheme === 'mailto:') void shell.openExternal(value);
  } catch {
    // Ignore malformed URLs.
  }
};

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Graphical Forecast Creator',
    icon: iconFile,
    backgroundColor: '#0b1220',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfSafe(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openExternalIfSafe(url);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  void mainWindow.loadURL(`${APP_ORIGIN}/`);
};

const buildMenu = (channel) => {
  const channelItem = (id, label) => ({
    label,
    type: 'radio',
    checked: channel === id,
    click: () => {
      try {
        writeChannel(settingsFile(), id);
      } catch (error) {
        log(`saving channel failed: ${error && error.message}`);
      }
      buildMenu(id);
      void switchChannel(id);
    },
  });
  const template = [
    { label: 'File', submenu: [{ role: 'quit' }] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [
        { label: `Version ${app.getVersion()} (${channel})`, enabled: false },
        { label: 'Check for updates', click: () => void checkForUpdates({ manual: true }) },
        { label: 'Update channel', submenu: [channelItem('stable', 'Stable'), channelItem('beta', 'Beta')] },
        { type: 'separator' },
        { label: 'Open gfcweather.com', click: () => openExternalIfSafe('https://gfcweather.com') },
        { label: 'Report a problem', click: () => openExternalIfSafe('https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/new/choose') },
        { label: 'Open log folder', click: () => void shell.showItemInFolder(logFile()) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
};

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    protocol.handle(SCHEME, handleAppRequest);
    const channel = readChannel(settingsFile(), buildInfo.channel);
    log(`start version=${app.getVersion()} channel=${channel} web=${buildInfo.webRef}@${buildInfo.webVersion}`);
    buildMenu(channel);
    createWindow();
    initUpdater({ channel, logger: log, windowGetter: () => mainWindow });
  });

  app.on('window-all-closed', () => {
    stopUpdater();
    app.quit();
  });
}
