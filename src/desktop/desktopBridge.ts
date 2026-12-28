/**
 * Desktop shell bridge. The Electron preload exposes `window.gfcDesktop` on the app origin only.
 * In the browser the bridge is absent, so every helper here reports "not desktop" and the web app is unchanged.
 */

export type DesktopCommand = 'import' | 'documentation' | 'feedback' | 'terms' | 'privacy' | 'usage-data';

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
 * Platform label for usage events and error tags. `web` is the browser; the desktop values come from
 * the Electron `process.platform` the preload reports. Unknown desktop platforms get `desktop-other`.
 */
export type ClientPlatform = 'web' | 'desktop-windows' | 'desktop-linux' | 'desktop-mac' | 'desktop-other';

const DESKTOP_PLATFORM_LABELS = new Map<string, ClientPlatform>([
  ['win32', 'desktop-windows'],
  ['linux', 'desktop-linux'],
  ['darwin', 'desktop-mac'],
]);

/** Returns the client platform label, or `web` when the desktop bridge is absent. */
export const getClientPlatform = (): ClientPlatform => {
  const bridge = getDesktopBridge();
  if (!bridge) return 'web';
  return DESKTOP_PLATFORM_LABELS.get(bridge.platform) ?? 'desktop-other';
};

/**
 * Asks the forecast workspace to open the import dialog. The request waits until a forecast page is
 * listening, so Ctrl+O from another page can navigate there first. Returns false when no editor that
 * can import is on screen, which means the caller has to open one.
 */
export const requestDesktopImport = (file: File | null = null): boolean => {
  pendingImport = { file };
  return !window.dispatchEvent(new Event(IMPORT_EVENT, { cancelable: true }));
};

/** Returns the waiting import request once, then clears it. */
export const takeDesktopImportRequest = (): DesktopImportRequest | null => {
  const request = pendingImport;
  pendingImport = null;
  return request;
};

/** Calls `listener` whenever a new import request is made. Returns an unsubscribe function. */
export const subscribeDesktopImport = (listener: () => void): (() => void) => {
  const handle = (event: Event) => {
    event.preventDefault();
    listener();
  };
  window.addEventListener(IMPORT_EVENT, handle);
  return () => window.removeEventListener(IMPORT_EVENT, handle);
};
