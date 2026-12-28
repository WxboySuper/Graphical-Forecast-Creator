import React from 'react';
import { Navigate, useLocation } from 'react-router';
import { isDesktopApp } from './desktopBridge';

/**
 * The desktop app opens straight into the forecast workspace, and Home still works after that. A window
 * load is the router's `default` history entry, so only that visit redirects. The browser always gets the home page.
 */
export const HomeRoute: React.FC<{ home: React.ReactElement; workspacePath: string }> = ({ home, workspacePath }) => {
  const { key } = useLocation();
  return isDesktopApp() && key === 'default' ? <Navigate to={workspacePath} replace /> : home;
};
