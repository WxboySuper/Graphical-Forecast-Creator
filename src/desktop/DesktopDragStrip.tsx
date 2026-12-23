import { isDesktopApp } from './desktopBridge';
import { useDesktopTitleBarTheme } from './useDesktopShell';

/** Drag area for screens without a navbar. Their backdrop is dark, so the caption buttons are too. */
export const DesktopDragStrip: React.FC = () => {
  useDesktopTitleBarTheme(true);
  return isDesktopApp() ? <div className="desktop-drag-strip" aria-hidden="true" /> : null;
};
