export const LEGACY_PATHS = ['/forecast', '/discussion', '/monitor', '/verification', '/cloud', '/account', '/admin', '/beta', '/beta-access'];

export const isPathOrSubpath = (pathname, prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export const isLegacyPath = (pathname) => LEGACY_PATHS.some((prefix) => isPathOrSubpath(pathname, prefix));

/** Returns whether a path is the plural /downloads alias of the download page. */
export const isDownloadsAlias = (pathname) => /^\/downloads\/?$/i.test(pathname);

/** Returns whether a path should be proxied to the application API. */
export const isApiPath = (pathname) => isPathOrSubpath(pathname, '/api');

/** Sends every marketing request through the Worker before Cloudflare asset handling. */
export const marketingWorkerFirstPaths = () => ['/*'];
