/**
 * React hooks for the desktop shell. Each one does nothing in the browser, so the web app behaves as before.
 */
import { useEffect } from 'react';
import { getDesktopBridge, type DesktopCommand } from './desktopBridge';

/** Calls `onCommand` for each native menu command while the page is inside the desktop shell. */
export const useDesktopCommands = (onCommand: (command: DesktopCommand) => void): void => {
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return undefined;
    return bridge.onCommand(onCommand);
  }, [onCommand]);
};

/** Keeps the window's caption buttons in step with the page's light or dark theme. */
export const useDesktopTitleBarTheme = (darkMode: boolean): void => {
  useEffect(() => {
    getDesktopBridge()?.setTitleBarTheme(darkMode ? 'dark' : 'light');
  }, [darkMode]);
};

/**
 * Hands a file dropped on the window to `onFile`. The window never navigates to the file. Drops that carry
 * no files, such as dragged text, are left alone so they still work in fields.
 */
export const useDesktopFileDrop = (onFile: (file: File) => void): void => {
  useEffect(() => {
    if (!getDesktopBridge()) return undefined;

    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const handleDragOver = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault();
    };
    const handleDrop = (event: DragEvent) => {
      // A drop zone or file input under the pointer keeps its own handling.
      const onFileInput = event.target instanceof HTMLInputElement && event.target.type === 'file';
      if (event.defaultPrevented || onFileInput || !carriesFiles(event)) return;
      event.preventDefault();
      const file = event.dataTransfer?.files?.[0];
      if (file) onFile(file);
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [onFile]);
};
