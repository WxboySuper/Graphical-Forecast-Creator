/**
 * Desktop shell bridge. The Electron preload exposes `window.gfcDesktop` on the app origin only.
 * In the browser the bridge is absent, so every helper here reports "not desktop" and the web app is unchanged.
 */

export type DesktopCommand = 'import' | 'documentation' | 'feedback' | 'terms' | 'privacy';

export interface GfcDesktopBridge {
  platform: string;
  showAppMenu: (x: number, y: number) => void;
  setTitleBarTheme: (theme: 'light' | 'dark') => void;
  onCommand: (callback: (command: DesktopCommand) => void) => () => void;
}

declare global {
  interface Window {
    gfcDesktop?: GfcDesktopBridge;
  }
}

/** A request to open the forecast import dialog, optionally with a file dropped on the window. */
export interface DesktopImportRequest {
  file: File | null;
}

const IMPORT_EVENT = 'gfc:desktop-import';

let pendingImport: DesktopImportRequest | null = null;

/** Returns the desktop bridge, or null in the browser. */
export const getDesktopBridge = (): GfcDesktopBridge | null =>
  (typeof window !== 'undefined' && window.gfcDesktop) || null;

export const isDesktopApp = (): boolean => getDesktopBridge() !== null;

/**
 * Asks the forecast workspace to open the import dialog. The request waits until a forecast page is
 * listening, so Ctrl+O from another page can navigate there first.
 */
export const requestDesktopImport = (file: File | null = null): void => {
  pendingImport = { file };
  window.dispatchEvent(new Event(IMPORT_EVENT));
};

/** Returns the waiting import request once, then clears it. */
export const takeDesktopImportRequest = (): DesktopImportRequest | null => {
  const request = pendingImport;
  pendingImport = null;
  return request;
};

/** Calls `listener` whenever a new import request is made. Returns an unsubscribe function. */
export const subscribeDesktopImport = (listener: () => void): (() => void) => {
  window.addEventListener(IMPORT_EVENT, listener);
  return () => window.removeEventListener(IMPORT_EVENT, listener);
};
