const RELEASES_URL = 'https://api.github.com/repos/WxboySuper/Graphical-Forecast-Creator/releases?per_page=100';
const RELEASES_PAGE = 'https://github.com/WxboySuper/Graphical-Forecast-Creator/releases';

export function selectDesktopAssets(releases) {
  const result = { windows: null, linux: null, macos: null };
  for (const release of releases) {
    if (!isEligibleBeta(release)) continue;
    addReleaseAssets(result, release.assets ?? []);
    if (hasAllPlatforms(result)) break;
  }
  return result;
}

function isEligibleBeta(release) {
  return !release.draft && /^v\d+\.\d+\.\d+-beta\.\d+$/.test(release.tag_name);
}

function addReleaseAssets(result, assets) {
  for (const asset of assets) {
    const name = asset.name.toLowerCase();
    if (!result.windows && name.endsWith('.exe')) result.windows = asset.browser_download_url;
    if (!result.linux && name.endsWith('.appimage')) result.linux = asset.browser_download_url;
    if (!result.macos && name.endsWith('.dmg')) result.macos = asset.browser_download_url;
  }
}

function hasAllPlatforms(result) {
  return Object.values(result).every(Boolean);
}

function setReleaseFallback(link) {
  link.href = RELEASES_PAGE;
  link.textContent = 'View releases';
  link.setAttribute('aria-label', `No ${link.dataset.downloadPlatform} beta installer is available. View all releases.`);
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
