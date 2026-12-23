import {
  isDesktopApp,
  requestDesktopImport,
  subscribeDesktopImport,
  takeDesktopImportRequest,
  type GfcDesktopBridge,
} from './desktopBridge';

const bridge = (): GfcDesktopBridge => ({
  platform: 'win32',
  showAppMenu: jest.fn(),
  setTitleBarTheme: jest.fn(),
  onCommand: jest.fn(() => () => undefined),
});

describe('desktopBridge', () => {
  afterEach(() => {
    delete window.gfcDesktop;
    takeDesktopImportRequest();
  });

  it('is off in the browser and on when the desktop shell exposes the bridge', () => {
    expect(isDesktopApp()).toBe(false);
    window.gfcDesktop = bridge();
    expect(isDesktopApp()).toBe(true);
  });

  it('hands an import request to subscribers, then only once to the page that takes it', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeDesktopImport(listener);
    const file = new File(['{}'], 'cycle.json', { type: 'application/json' });

    requestDesktopImport(file);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(takeDesktopImportRequest()).toEqual({ file });
    expect(takeDesktopImportRequest()).toBeNull();
    unsubscribe();
  });

  it('keeps a request made before a forecast page mounts, so Ctrl+O works from other pages', () => {
    requestDesktopImport(null);
    expect(takeDesktopImportRequest()).toEqual({ file: null });
  });

  it('reports whether an import-capable editor is on screen, so other pages know to move first', () => {
    expect(requestDesktopImport(null)).toBe(false);
    const unsubscribe = subscribeDesktopImport(() => undefined);
    expect(requestDesktopImport(null)).toBe(true);
    unsubscribe();
  });

  it('stops notifying a subscriber after it unsubscribes', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeDesktopImport(listener);
    unsubscribe();
    requestDesktopImport(null);
    expect(listener).not.toHaveBeenCalled();
  });
});
