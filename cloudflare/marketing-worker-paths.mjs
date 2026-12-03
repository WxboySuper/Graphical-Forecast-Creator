export const LEGACY_PATHS = ['/forecast', '/discussion', '/monitor', '/verification', '/cloud', '/account', '/admin', '/beta', '/beta-access'];

export const isPathOrSubpath = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export const isLegacyPath = (pathname) => LEGACY_PATHS.some((prefix) => isPathOrSubpath(pathname, prefix));

/** Identifies requests that must be proxied to the app API. */
export const isApiPath = (pathname) => isPathOrSubpath(pathname, '/api');

// Static Assets can emit redirects before the Worker for files with a
// trailing-slash counterpart. Canonical host and legacy routing must run first.
export const marketingWorkerFirstPaths = () => ['/*'];
