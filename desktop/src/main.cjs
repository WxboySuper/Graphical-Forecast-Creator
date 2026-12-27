'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, dialog, ipcMain, Menu, net, screen, session, shell } = require('electron');
const {
  canSelfUpdate,
  channelForBuild,
  cleanUserAgent,
  isAllowedPermission,
  isPopupAllowed,
  normalizeAppOrigin,
  readChannel,
  resolveAppFile,
  restoreAppOrigin,
  restoreAppReferrer,
  shouldServeLocally,
  writeChannel,
} = require('./shared.cjs');
const {
  DESKTOP_IPC,
  buildAppMenuTemplate,
  buildMoreMenuTemplate,
  isDesktopCommand,
  isMainFrameLoadFailure,
  isPageProcessFailure,
  isTrustedAppFrame,
  pageRecoveryChoice,
  pageRecoveryDialog,
  registerDownloadHandling,
  shouldOfferPageRecovery,
  titleBarOverlayFor,
} = require('./desktop-shell.cjs');
const { createBrowserSignInHandoff, shouldHandOffToBrowser, usesClerkSignIn } = require('./browser-sign-in.cjs');
const { isSignInTraffic, redact } = require('./diagnostics.cjs');
const { MIN_SIZE, readState, restoreState, writeState } = require('./window-state.cjs');
const { checkForUpdates, initUpdater, stopUpdater, switchChannel } = require('./updater.cjs');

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
// The app is served from disk but keeps its real origin, so Firebase and Clerk sign-in work unchanged.
const APP_ORIGIN = normalizeAppOrigin(buildInfo.appOrigin);
const AUTH_HOSTS = Array.isArray(buildInfo.authHosts) ? buildInfo.authHosts.filter((host) => typeof host === 'string') : [];
const CLERK_BUILD = usesClerkSignIn(buildInfo, APP_ORIGIN);
const isSignInUrl = (value) => isPopupAllowed(value, AUTH_HOSTS);
const settingsFile = () => path.join(app.getPath('userData'), 'desktop-settings.json');
const windowStateFile = () => path.join(app.getPath('userData'), 'window-state.json');
const logFile = () => path.join(app.getPath('userData'), 'desktop.log');

const log = (message) => {
  try {
    fs.appendFileSync(logFile(), `${new Date().toISOString()} ${message}\n`);
  } catch {
    // Logging must never break the app.
  }
};

// macOS only installs updates for signed apps, and the test builds are not signed with a developer certificate.
// Store (appx) packages are updated by Windows, so the app must not check for or install updates itself there.
const CAN_SELF_UPDATE = canSelfUpdate({ platform: process.platform, windowsStore: process.windowsStore });

let mainWindow = null;

/** Answers a page or asset request for the app origin from disk, or with a 404 when the file is missing. */
const serveLocalFile = async (url) => {
  try {
    const file = resolveAppFile(webRoot, url.pathname);
    if (!file) return new Response('Not found', { status: 404 });
    return await net.fetch(pathToFileURL(file).toString());
  } catch (error) {
    log(`local file failed ${url.pathname}: ${error && error.message}`);
    return new Response('Desktop shell error', { status: 500 });
  }
};

/** Serves the packaged web app for its own origin. Everything else goes to the network untouched. */
const handleHttpsRequest = (request) => {
  const url = new URL(request.url);
  if (url.origin === APP_ORIGIN && request.method === 'GET' && shouldServeLocally(url.pathname)) return serveLocalFile(url);
  restoreAppOrigin(request, APP_ORIGIN, AUTH_HOSTS);
  restoreAppReferrer(request, APP_ORIGIN);
  return net.fetch(request, { bypassCustomProtocolHandlers: true }).then((response) => {
    if (response.status >= 400 && isSignInTraffic(url, APP_ORIGIN, AUTH_HOSTS)) log(redact(`sign-in request ${response.status} ${url.origin}${url.pathname}`));
    return response;
  }, (error) => {
    log(redact(`network request failed ${url.origin}${url.pathname}: ${error && error.message}`));
    throw error;
  });
};

const isAppUrl = (value) => {
  try {
    return new URL(value).origin === APP_ORIGIN;
  } catch {
    return false;
  }
};

const openExternalIfSafe = (value) => {
  try {
    const { protocol: scheme } = new URL(value);
    if (scheme === 'https:' || scheme === 'http:' || scheme === 'mailto:') void shell.openExternal(value);
  } catch {
    // Ignore malformed URLs.
  }
};

let browserSignIn = null;
let signInDialogAbort = null;

const showMainMessage = (options) => (mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options));

const focusMainWindow = () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

let recoveryDialogOpen = false;
// Set on before-quit, which app.quit() and autoUpdater.quitAndInstall() both emit. The page stops during shutdown.
let quitting = false;

/**
 * Asks Reload or Quit when the page stops or fails to load, since the window would otherwise stay blank.
 * Only one dialog is open at a time, so repeated events do not stack.
 */
const offerPageRecovery = (kind) => {
  if (!shouldOfferPageRecovery({ quitting, dialogOpen: recoveryDialogOpen, hasWindow: Boolean(mainWindow) })) return;
  recoveryDialogOpen = true;
  // A minimized or background window can hide a modal dialog on Windows, so bring it forward first.
  focusMainWindow();
  void showMainMessage(pageRecoveryDialog(kind))
    .then(({ response }) => {
      if (pageRecoveryChoice(response) === 'quit') {
        app.quit();
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
    })
    .catch((error) => log(`page recovery dialog failed: ${error && error.message}`))
    .finally(() => {
      recoveryDialogOpen = false;
    });
};

/**
 * Sends Google sign-in to the default browser. The app keeps its page, shows one non-blocking dialog with Cancel,
 * and resumes from the completion route once the browser returns a ticket. A new attempt replaces the old one.
 */
const beginBrowserSignIn = () => {
  if (!browserSignIn) {
    browserSignIn = createBrowserSignInHandoff({ appOrigin: APP_ORIGIN, openExternal: (url) => shell.openExternal(url), log });
  }
  signInDialogAbort?.abort();
  const dialogAbort = new AbortController();
  signInDialogAbort = dialogAbort;
  const attempt = browserSignIn.start();
  const closeDialog = () => {
    dialogAbort.abort();
    if (signInDialogAbort === dialogAbort) signInDialogAbort = null;
  };

  void showMainMessage({
    type: 'info',
    buttons: ['Cancel'],
    cancelId: 0,
    message: 'Finish signing in in your browser',
    detail: 'GFC will continue here when you return. Cancel to go back to the sign-in page.',
    signal: dialogAbort.signal,
  })
    .then(({ response }) => {
      // Closing the dialog after success also resolves it, so only a click on Cancel counts.
      if (response === 0 && !dialogAbort.signal.aborted) attempt.cancel();
    })
    .catch(() => {});

  void attempt.result.then((outcome) => {
    closeDialog();
    if (outcome.outcome === 'replaced') return;
    if (outcome.outcome === 'ticket') {
      if (!mainWindow) return;
      focusMainWindow();
      void mainWindow.loadURL(`${APP_ORIGIN}/desktop-sign-in/complete#ticket=${encodeURIComponent(outcome.ticket)}`)
        // The error can carry the URL with the ticket, so only the fact is logged.
        .catch(() => log('could not load the sign-in completion page'));
      return;
    }
    // Cancelled, timed out or failed: the page may still show a spinner, so reload it to a usable sign-in page.
    if (mainWindow) mainWindow.webContents.reload();
    if (outcome.outcome === 'timeout') {
      void showMainMessage({ type: 'info', message: 'The sign-in timed out.', detail: 'Start it again from GFC when you are ready.' }).catch(() => {});
    }
    if (outcome.outcome === 'failed') {
      void showMainMessage({ type: 'error', message: 'Could not open your browser.', detail: 'Check your default browser, then try again.' }).catch(() => {});
    }
  });
};

const createWindow = () => {
  const saved = restoreState(readState(windowStateFile()), screen.getAllDisplays());
  mainWindow = new BrowserWindow({
    x: saved.x,
    y: saved.y,
    width: saved.width,
    height: saved.height,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    title: 'Graphical Forecast Creator',
    icon: iconFile,
    backgroundColor: '#0b1220',
    // The navbar draws the title bar. The window keeps only its caption buttons, in the overlay colours.
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...titleBarOverlayFor('light') },
    // Centres the macOS window buttons in the 48px navbar. Other systems ignore it.
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--gfc-app-origin=${APP_ORIGIN}`],
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (shouldHandOffToBrowser(CLERK_BUILD, url)) {
      beginBrowserSignIn();
      return { action: 'deny' };
    }
    // Sign-in popups need their opener, so they stay in the app. Other links open in the browser.
    if (isSignInUrl(url)) {
      return {
        action: 'allow',
        // Sign-in popups keep the normal frame and have no menu bar.
        overrideBrowserWindowOptions: {
          width: 520,
          height: 700,
          parent: mainWindow,
          titleBarStyle: 'default',
          autoHideMenuBar: true,
          icon: iconFile,
        },
      };
    }
    openExternalIfSafe(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('did-create-window', (child) => {
    child.setMenuBarVisibility(false);
    // A sign-in popup keeps its opener, so it may not open more windows or wander off the sign-in hosts.
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guard = (event, url) => {
      if (shouldHandOffToBrowser(CLERK_BUILD, url)) {
        event.preventDefault();
        child.close();
        beginBrowserSignIn();
        return;
      }
      if (!isAppUrl(url) && !isSignInUrl(url)) event.preventDefault();
    };
    child.webContents.on('will-navigate', guard);
    child.webContents.on('will-redirect', guard);
  });
  const guardMainNavigation = (event, url) => {
    // Redirects also fire for iframes (Google One Tap), which must not open the browser on their own.
    if (event.isMainFrame !== false && shouldHandOffToBrowser(CLERK_BUILD, url)) {
      event.preventDefault();
      beginBrowserSignIn();
      return;
    }
    // Redirect-style sign-in (Clerk's Google button) navigates the main window to the sign-in host and back.
    if (isAppUrl(url) || isSignInUrl(url)) return;
    event.preventDefault();
    openExternalIfSafe(url);
  };
  mainWindow.webContents.on('will-navigate', guardMainNavigation);
  mainWindow.webContents.on('will-redirect', guardMainNavigation);
  // The first argument carries level and message; the positional ones after it are deprecated.
  mainWindow.webContents.on('console-message', (details) => {
    if (details.level === 'error') log(redact(`page error: ${details.message}`));
  });
  // The page blocks closing while a forecast has unsaved changes. Electron shows nothing for that by itself,
  // so without this question the close button would seem to do nothing.
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const response = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Stay', 'Leave without saving'],
      defaultId: 0,
      cancelId: 0,
      message: 'You have unsaved changes.',
      detail: 'If you leave now, the changes since your last save can be lost.',
    });
    if (response === 1) event.preventDefault();
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log(`page process gone: ${details.reason}`);
    if (isPageProcessFailure(details.reason)) offerPageRecovery('gone');
  });
  // The URL is left out of the log because the completion route carries a sign-in ticket in its fragment.
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
    if (!isMainFrameLoadFailure(errorCode, isMainFrame)) return;
    log(`main page failed to load: ${errorCode} ${errorDescription}`);
    offerPageRecovery('load-failed');
  });
  if (saved.maximized) mainWindow.maximize();
  // Windows reports isMaximized() as false while minimized, so follow the events instead.
  let maximized = saved.maximized;
  mainWindow.on('maximize', () => {
    maximized = true;
  });
  mainWindow.on('unmaximize', () => {
    maximized = false;
  });
  const saveWindowState = () => {
    if (!mainWindow || mainWindow.isFullScreen()) return;
    try {
      writeState(windowStateFile(), { ...mainWindow.getNormalBounds(), maximized });
    } catch (error) {
      log(`saving window state failed: ${error && error.message}`);
    }
  };
  mainWindow.on('close', saveWindowState);
  mainWindow.on('closed', () => {
    browserSignIn?.cancel();
    mainWindow = null;
  });
  void mainWindow.loadURL(`${APP_ORIGIN}/`);
};

/** Signs this app out by removing cookies only. Forecasts and settings live in other storage and stay. */
const resetSignIn = async () => {
  const { response } = await showMainMessage({
    type: 'question',
    buttons: ['Reset sign-in', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: 'Reset sign-in?',
    detail: 'You will be signed out of GFC on this computer and can sign in again. Your saved forecasts stay.',
  });
  if (response !== 0) return;
  // A pending browser sign-in would sign the user straight back in.
  browserSignIn?.cancel();
  await session.defaultSession.clearStorageData({ storages: ['cookies'] });
  log('sign-in reset');
  if (mainWindow) await mainWindow.loadURL(`${APP_ORIGIN}/account`);
};

// The update channel the window is on. The "more" menu reads it each time it opens.
let currentChannel = 'stable';

/** Sends a menu command to the page. The menu only ever targets the app window. */
const sendCommand = (command) => {
  if (!isDesktopCommand(command) || !mainWindow || mainWindow.isDestroyed()) return;
  focusMainWindow();
  mainWindow.webContents.send(DESKTOP_IPC.command, command);
};

/** Switches the update channel from the "more" menu, remembers the choice and checks the new feed. */
const setChannel = (id) => {
  try {
    writeChannel(settingsFile(), id);
  } catch (error) {
    log(`saving channel failed: ${error && error.message}`);
  }
  currentChannel = id;
  void switchChannel(id);
};

/** The overflow menu opened from the navbar. The menu bar itself is hidden, so this is the only place for these items. */
const buildMoreMenu = () =>
  Menu.buildFromTemplate(buildMoreMenuTemplate({
    version: app.getVersion(),
    channel: currentChannel,
    onCommand: sendCommand,
    // Only Clerk keeps its session in cookies; Firebase builds would stay signed in.
    onResetSignIn: CLERK_BUILD
      ? () => void resetSignIn().catch((error) => log(redact(`sign-in reset failed: ${error && error.message}`)))
      : undefined,
    onCheckUpdates: CAN_SELF_UPDATE ? () => void checkForUpdates({ manual: true }) : undefined,
    onSetChannel: CAN_SELF_UPDATE ? setChannel : undefined,
    onReportProblem: () => openExternalIfSafe('https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/new/choose'),
    onOpenLogs: () => void shell.showItemInFolder(logFile()),
  }));

/** Installs the hidden menu that holds the keyboard accelerators. Its menu bar is never shown. */
const installAppMenu = () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenuTemplate({ onCommand: sendCommand, platform: process.platform })));
};

const toCoordinate = (value) => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);

/** Only the app's own top frame may use the bridge. Anything else is ignored without a reply. */
const isTrustedBridgeSender = (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  return isTrustedAppFrame(event.senderFrame, mainWindow.webContents.mainFrame, APP_ORIGIN);
};

const registerBridgeHandlers = () => {
  ipcMain.on(DESKTOP_IPC.showMenu, (event, point) => {
    if (!isTrustedBridgeSender(event) || !point) return;
    buildMoreMenu().popup({ window: mainWindow, x: toCoordinate(point.x), y: toCoordinate(point.y) });
  });
  ipcMain.on(DESKTOP_IPC.setTitleBarTheme, (event, theme) => {
    // macOS keeps its own traffic lights, so there is no overlay to colour.
    if (!isTrustedBridgeSender(event) || process.platform === 'darwin') return;
    try {
      mainWindow.setTitleBarOverlay(titleBarOverlayFor(theme));
    } catch (error) {
      log(`setting the title bar failed: ${error && error.message}`);
    }
  });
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
    session.defaultSession.setUserAgent(cleanUserAgent(session.defaultSession.getUserAgent()));
    session.defaultSession.protocol.handle('https', handleHttpsRequest);
    // Electron grants every permission by default. Only the app's own origin gets the two it uses.
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      callback(isAllowedPermission(permission, details.requestingUrl, APP_ORIGIN));
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => isAllowedPermission(permission, requestingOrigin, APP_ORIGIN));
  registerDownloadHandling(session.defaultSession);
    const channel = channelForBuild(app.getVersion(), readChannel(settingsFile(), buildInfo.channel));
    currentChannel = channel;
    log(`start version=${app.getVersion()} channel=${channel} web=${buildInfo.webRef}@${buildInfo.webVersion}`);
    installAppMenu();
    registerBridgeHandlers();
    createWindow();
    if (CAN_SELF_UPDATE) initUpdater({ channel, logger: log, windowGetter: () => mainWindow });
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('window-all-closed', () => {
    stopUpdater();
    app.quit();
  });
}
