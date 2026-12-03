export const LEGACY_PATHS = ['/forecast', '/discussion', '/monitor', '/verification', '/cloud', '/account', '/admin', '/beta', '/beta-access'];

/** Checks whether a request path equals a prefix or is nested beneath it. */
export const isPathOrSubpath = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Identifies requests that use one of the legacy app routes. */
export const isLegacyPath = (pathname) => LEGACY_PATHS.some((prefix) => isPathOrSubpath(pathname, prefix));

/** Identifies requests that must be proxied to the app API. */
export const isApiPath = (pathname) => isPathOrSubpath(pathname, '/api');

/** Sends all marketing routes through canonical and legacy Worker routing before asset handling. */
export const marketingWorkerFirstPaths = () => ['/*', ...LEGACY_PATHS.flatMap((prefix) => [prefix, `${prefix}/*`]), '/api', '/api/*'];
