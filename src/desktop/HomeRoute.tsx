import React from 'react';
import { Navigate } from 'react-router';
import { isDesktopApp } from './desktopBridge';

/** The desktop app opens straight into the forecast workspace. The browser keeps the home page. */
export const HomeRoute: React.FC<{ home: React.ReactElement; workspacePath: string }> = ({ home, workspacePath }) =>
  isDesktopApp() ? <Navigate to={workspacePath} replace /> : home;
