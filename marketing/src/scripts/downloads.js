const RELEASES_URL = 'https://api.github.com/repos/WxboySuper/Graphical-Forecast-Creator/releases?per_page=100';
const RELEASES_PAGE = 'https://github.com/WxboySuper/Graphical-Forecast-Creator/releases';

const isEligibleRelease = (release) => !release.draft && /^v\d+\.\d+\.\d+-beta\.\d+$/.test(release.tag_name);

const ASSET_MATCHERS = {
  windows: (name) => name.endsWith('.exe') && !name.endsWith('.blockmap'),
  linux: (name) => name.endsWith('.appimage'),
  macos: (name) => name.endsWith('.dmg'),
};

export function selectDesktopAssets(releases) {
  const result = { windows: null, linux: null, macos: null };
  for (const release of releases) {
    if (!isEligibleRelease(release)) continue;
    for (const [platform, matches] of Object.entries(ASSET_MATCHERS)) {
      if (result[platform]) continue;
      const asset = release.assets?.find(({ name }) => matches(name.toLowerCase()));
      if (asset) result[platform] = asset.browser_download_url;
    }
    if (Object.values(result).every(Boolean)) break;
  }
  return result;
}

function setReleaseFallback(link) {
  link.href = RELEASES_PAGE;
  link.textContent = 'View releases';
  link.setAttribute('aria-label', `View ${link.dataset.downloadPlatform} releases`);
  link.classList.remove('download-disabled');
  link.removeAttribute('aria-disabled');
}

export async function loadDownloads(fetcher = fetch) {
  const response = await fetcher(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' } });
  if (!response.ok) throw new Error(`GitHub releases returned ${response.status}`);
  return selectDesktopAssets(await response.json());
}

function renderDownloads(links) {
  document.querySelectorAll('[data-download-platform]').forEach((link) => {
    const url = links[link.dataset.downloadPlatform];
    if (url) { link.href = url; link.classList.remove('download-disabled'); link.removeAttribute('aria-disabled'); }
    else setReleaseFallback(link);
  });
}

if (typeof document !== 'undefined') loadDownloads().then(renderDownloads).catch(() => {
  document.querySelectorAll('[data-download-platform]').forEach(setReleaseFallback);
});
