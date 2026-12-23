import { renderHook } from '@testing-library/react';
import { useDesktopCommands, useDesktopFileDrop, useDesktopTitleBarTheme } from './useDesktopShell';
import type { GfcDesktopBridge } from './desktopBridge';

const makeBridge = (): GfcDesktopBridge & { emit: (command: 'import' | 'terms') => void } => {
  let listener: ((command: 'import' | 'terms') => void) | null = null;
  return {
    platform: 'win32',
    showAppMenu: jest.fn(),
    setTitleBarTheme: jest.fn(),
    onCommand: jest.fn((callback) => {
      listener = callback;
      return () => {
        listener = null;
      };
    }),
    emit: (command) => listener?.(command),
  };
};

const dropEvent = (types: string[], files: File[]): Event => {
  const event = new Event('drop', { cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types, files } });
  return event;
};

describe('useDesktopShell hooks', () => {
  afterEach(() => {
    delete window.gfcDesktop;
  });

  it('subscribes to native commands only in the desktop app and unsubscribes on unmount', () => {
    const onCommand = jest.fn();
    const { unmount } = renderHook(() => useDesktopCommands(onCommand));
    expect(onCommand).not.toHaveBeenCalled();

    const bridge = makeBridge();
    window.gfcDesktop = bridge;
    const { unmount: unmountDesktop } = renderHook(() => useDesktopCommands(onCommand));
    bridge.emit('terms');
    expect(onCommand).toHaveBeenCalledWith('terms');
    unmountDesktop();
    bridge.emit('terms');
    expect(onCommand).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('sends the light or dark theme to the title bar', () => {
    const bridge = makeBridge();
    window.gfcDesktop = bridge;
    const { rerender } = renderHook(({ dark }) => useDesktopTitleBarTheme(dark), { initialProps: { dark: false } });
    rerender({ dark: true });
    expect(bridge.setTitleBarTheme).toHaveBeenNthCalledWith(1, 'light');
    expect(bridge.setTitleBarTheme).toHaveBeenNthCalledWith(2, 'dark');
  });

  it('takes a dropped file without letting the window navigate to it', () => {
    window.gfcDesktop = makeBridge();
    const onFile = jest.fn();
    renderHook(() => useDesktopFileDrop(onFile));
    const file = new File(['{}'], 'cycle.json', { type: 'application/json' });
    const event = dropEvent(['Files'], [file]);

    window.dispatchEvent(event);

    expect(onFile).toHaveBeenCalledWith(file);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a drop that another control already handled', () => {
    window.gfcDesktop = makeBridge();
    const onFile = jest.fn();
    renderHook(() => useDesktopFileDrop(onFile));
    const event = dropEvent(['Files'], [new File(['{}'], 'cycle.json')]);
    event.preventDefault();

    window.dispatchEvent(event);

    expect(onFile).not.toHaveBeenCalled();
  });

  it('leaves non-file drops alone so text can still be dropped into fields', () => {
    window.gfcDesktop = makeBridge();
    const onFile = jest.fn();
    renderHook(() => useDesktopFileDrop(onFile));
    const event = dropEvent(['text/plain'], []);

    window.dispatchEvent(event);

    expect(onFile).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('does not touch drops in the browser', () => {
    const onFile = jest.fn();
    renderHook(() => useDesktopFileDrop(onFile));
    const event = dropEvent(['Files'], [new File(['{}'], 'cycle.json')]);

    window.dispatchEvent(event);

    expect(onFile).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
