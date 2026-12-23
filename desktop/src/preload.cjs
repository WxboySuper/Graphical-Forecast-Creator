'use strict';

/**
 * Exposes the smallest possible desktop API to the app page as `window.gfcDesktop`.
 *
 * The window is sandboxed, so this file cannot require local modules. The channel names and
 * command list are copies of desktop-shell.cjs, and main.cjs validates every message again.
 * The API exists only on the app origin, so sign-in popups and other sites never see it.
 */
const { contextBridge, ipcRenderer } = require('electron');

const IPC = Object.freeze({
  showMenu: 'gfc:show-app-menu',
  setTitleBarTheme: 'gfc:set-titlebar-theme',
  command: 'gfc:command',
});
const COMMANDS = Object.freeze(['import', 'documentation', 'feedback', 'terms', 'privacy', 'usage-data']);
const ORIGIN_ARG = '--gfc-app-origin=';

const appOriginArg = process.argv.find((arg) => arg.startsWith(ORIGIN_ARG));
const appOrigin = appOriginArg ? appOriginArg.slice(ORIGIN_ARG.length) : null;

if (appOrigin && window.location.origin === appOrigin) {
  contextBridge.exposeInMainWorld('gfcDesktop', {
    platform: process.platform,
    /** Opens the native "more" menu at a point in the page, in CSS pixels. */
    showAppMenu(x, y) {
      ipcRenderer.send(IPC.showMenu, { x: Number(x), y: Number(y) });
    },
    setTitleBarTheme(theme) {
      ipcRenderer.send(IPC.setTitleBarTheme, theme === 'dark' ? 'dark' : 'light');
    },
    /** Calls `callback` with each menu command. Returns a function that stops listening. */
    onCommand(callback) {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, command) => {
        if (COMMANDS.includes(command)) callback(command);
      };
      ipcRenderer.on(IPC.command, listener);
      return () => {
        ipcRenderer.removeListener(IPC.command, listener);
      };
    },
  });
}
