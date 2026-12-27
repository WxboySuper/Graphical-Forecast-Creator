'use strict';

/**
 * Pure helpers for the native shell: IPC names, the renderer command allowlist, sender trust,
 * title bar colours and the menu templates. Electron wiring lives in main.cjs.
 */

const { isPrereleaseVersion } = require('./shared.cjs');

const DESKTOP_IPC = Object.freeze({
  showMenu: 'gfc:show-app-menu',
  setTitleBarTheme: 'gfc:set-titlebar-theme',
  command: 'gfc:command',
});

/** Commands the native menus send to the page. The page decides what each one does. */
const DESKTOP_COMMANDS = Object.freeze(['import', 'documentation', 'feedback', 'terms', 'privacy', 'usage-data']);

/** Labels for the update channels, in menu order. */
const CHANNEL_LABELS = Object.freeze({ stable: 'Stable', beta: 'Beta' });

/** Compact title bar height in device pixels. The web navbar uses the same value in desktop. */
const TITLE_BAR_HEIGHT = 48;

/** Opaque versions of the navbar background and text colours, because the overlay cannot be translucent. */
const TITLE_BAR_THEMES = Object.freeze({
  light: Object.freeze({ color: '#ffffff', symbolColor: '#0f172a' }),
  dark: Object.freeze({ color: '#0f172a', symbolColor: '#e2e8f0' }),
});

const normalizeTitleBarTheme = (value) => (value === 'dark' ? 'dark' : 'light');

const titleBarOverlayFor = (theme) => ({ ...TITLE_BAR_THEMES[normalizeTitleBarTheme(theme)], height: TITLE_BAR_HEIGHT });

const isDesktopCommand = (value) => typeof value === 'string' && DESKTOP_COMMANDS.includes(value);

const originOf = (value) => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

/**
 * True only for the top-level frame of the app window, on the app origin. Iframes, sign-in popups and
 * other origins never get to call the bridge, even if they somehow load the preload.
 */
const isTrustedAppFrame = (frame, mainFrame, appOrigin) => {
  if (!frame || !mainFrame || frame !== mainFrame) return false;
  return originOf(frame.url) === appOrigin;
};

/** Menu bar template with the accelerators. The menu bar is hidden, but its accelerators still work. */
const buildAppMenuTemplate = ({ onCommand, platform }) => [
  // macOS puts the first menu under the app's name, so it gets the standard one (About, Hide, Quit).
  ...(platform === 'darwin' ? [{ role: 'appMenu' }] : []),
  {
    label: 'File',
    submenu: [
      { label: 'Open Forecast…', accelerator: 'CmdOrCtrl+O', click: () => onCommand('import') },
      { type: 'separator' },
      { role: platform === 'darwin' ? 'close' : 'quit' },
    ],
  },
  { role: 'editMenu' },
  { role: 'viewMenu' },
];

/** The "more" menu shown from the navbar. Web-only actions go back to the page as commands. */
const buildMoreMenuTemplate = ({ version, channel, channels = CHANNEL_LABELS, onCommand, onCheckUpdates, onSetChannel, onReportProblem, onOpenLogs, onResetSignIn }) => [
  { label: `Version ${version} (${channel})`, enabled: false },
  // Left out where the app cannot update itself.
  ...(onCheckUpdates ? [{ label: 'Check for updates', click: () => onCheckUpdates() }] : []),
  // Prerelease builds stay on beta until a stable desktop release exists, so they get no channel choice.
  ...(onCheckUpdates && !isPrereleaseVersion(version) ? [{
    label: 'Update channel',
    submenu: Object.entries(channels).map(([id, label]) => ({
      label,
      type: 'radio',
      checked: channel === id,
      click: () => onSetChannel(id),
    })),
  }] : []),
  { type: 'separator' },
  { label: 'Documentation', click: () => onCommand('documentation') },
  { label: 'Send feedback', click: () => onCommand('feedback') },
  { label: 'Terms of Service', click: () => onCommand('terms') },
  { label: 'Privacy Policy', click: () => onCommand('privacy') },
  { label: 'Usage data', click: () => onCommand('usage-data') },
  { type: 'separator' },
  ...(onResetSignIn ? [{ label: 'Reset sign-in…', click: () => onResetSignIn() }] : []),
  { label: 'Report a problem', click: () => onReportProblem() },
  { label: 'Open log folder', click: () => onOpenLogs() },
];

/** Without a title, Electron heads the Save dialog with the download's blob: or data: URL. */
const nameSaveDialog = (item) => item.setSaveDialogOptions({ title: 'Save As' });

/** Register the download handler on the session used by the window. */
const registerDownloadHandling = (session) => session.on('will-download', (_event, item) => nameSaveDialog(item));

module.exports = {
  CHANNEL_LABELS,
  DESKTOP_COMMANDS,
  DESKTOP_IPC,
  TITLE_BAR_HEIGHT,
  buildAppMenuTemplate,
  buildMoreMenuTemplate,
  isDesktopCommand,
  isTrustedAppFrame,
  nameSaveDialog,
  registerDownloadHandling,
  normalizeTitleBarTheme,
  titleBarOverlayFor,
};
