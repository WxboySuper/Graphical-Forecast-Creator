/**
 * Short download links: /download/windows, /download/macos and /download/linux
 * redirect to the newest beta installer. The desktop update feed is the first
 * source because it is a plain file and has no API rate limit. The releases API
 * is the fallback and picks the newest beta that has a matching installer.
 */
const REPO_URL = 'https://github.com/WxboySuper/Graphical-Forecast-Creator';
const RELEASES_API = 'https://api.github.com/repos/WxboySuper/Graphical-Forecast-Creator/releases?per_page=100';
// Beta builds are prereleases, so the fallback lists those.
export const RELEASES_PAGE = `${REPO_URL}/releases?q=prerelease%3Atrue`;

const PLATFORMS = {
  windows: { feed: 'latest.yml', extension: '.exe' },
  macos: { feed: 'latest-mac.yml', extension: '.dmg' },
  linux: { feed: 'latest-linux.yml', extension: '.appimage' },
};

const CACHE = { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '300-599': 30 } } };
// A stalled GitHub request must not stop the next source from being tried.
const options = (extra = {}) => ({ ...CACHE, signal: AbortSignal.timeout(3000), ...extra });
const BETA_VERSION = /^\d+\.\d+\.\d+-beta\.\d+$/;
const FILE_NAME = /^[A-Za-z0-9._-]+$/;

/** Returns whether a path is the plural /downloads alias of the download page. */
export const isDownloadsAlias = (pathname) => /^\/downloads\/?$/i.test(pathname);

/** Returns the platform named by a /download/<platform> path, or null. */
export const downloadPlatform = (pathname) => {
  const match = /^\/download\/(windows|macos|linux)\/?$/i.exec(pathname);
  return match ? match[1].toLowerCase() : null;
};

const yamlValue = (text, key) => new RegExp(`^${key}: *(\\S+)\\s*$`, 'm').exec(text)?.[1] ?? '';

const fromFeed = async ({ feed, extension }, fetcher) => {
  const response = await fetcher(`${REPO_URL}/releases/download/desktop-channel-beta/${feed}`, options());
  if (!response.ok) return null;
  const text = await response.text();
  const version = yamlValue(text, 'version');
  // The installer may be listed only under files, so read every entry.
  const file = [...text.matchAll(/^ *(?:- )?(?:url|path): *(\S+)\s*$/gm)]
    .map(([, name]) => name)
    .find((name) => FILE_NAME.test(name) && name.toLowerCase().endsWith(extension));
  if (!file || !BETA_VERSION.test(version)) return null;
  const url = `${REPO_URL}/releases/download/v${version}/${file}`;
  // GitHub answers an existing asset with a redirect to its storage.
  const probe = await fetcher(url, options({ method: 'HEAD', redirect: 'manual' }));
  return probe.status >= 200 && probe.status < 400 ? url : null;
};

const isBeta = (release) => !release.draft && /^v\d+\.\d+\.\d+-beta\.\d+$/.test(release.tag_name);
const publishedAt = (release) => Date.parse(release.published_at) || 0;

const fromReleases = async ({ extension }, fetcher) => {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'gfc-marketing' };
  const response = await fetcher(RELEASES_API, options({ headers }));
  if (!response.ok) return null;
  const releases = (await response.json()).filter(isBeta).sort((a, b) => publishedAt(b) - publishedAt(a));
  const assets = releases.flatMap((release) => release.assets ?? []);
  return assets.find(({ name }) => name.toLowerCase().endsWith(extension))?.browser_download_url ?? null;
};

const resolveInstaller = async (platform, fetcher) => {
  for (const source of [fromFeed, fromReleases]) {
    try {
      const url = await source(PLATFORMS[platform], fetcher);
      if (url) return url;
    } catch {
      // Try the next source.
    }
  }
  return null;
};

export const downloadRedirect = async (request, platform, fetcher = fetch) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const installer = await resolveInstaller(platform, fetcher);
  return new Response(null, {
    status: 302,
    headers: {
      Location: installer ?? RELEASES_PAGE,
      'Cache-Control': installer ? 'public, max-age=300' : 'no-store',
      'Strict-Transport-Security': 'max-age=31536000',
    },
  });
};
