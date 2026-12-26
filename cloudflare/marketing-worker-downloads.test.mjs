import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './marketing-worker.mjs';
import { RELEASES_PAGE, downloadPlatform, downloadRedirect } from './marketing-worker-downloads.mjs';

const REPO = 'https://github.com/WxboySuper/Graphical-Forecast-Creator';
const get = new Request('https://gfcweather.com/download/windows');
const feed = (version, file) => new Response(`version: ${version}\nfiles:\n  - url: update.zip\n  - url: ${file}\npath: update.zip\n`);
const release = (tag, published, names) => ({
  tag_name: tag,
  draft: false,
  published_at: published,
  assets: names.map((name) => ({ name, browser_download_url: `https://example.test/${tag}/${name}` })),
});
const location = async (platform, fetcher) => (await downloadRedirect(get, platform, fetcher)).headers.get('location');

test('matches only the three platform paths', () => {
  assert.equal(downloadPlatform('/download/macos'), 'macos');
  assert.equal(downloadPlatform('/download/Windows/'), 'windows');
  assert.equal(downloadPlatform('/download'), null);
  assert.equal(downloadPlatform('/download/android'), null);
});

test('redirects to the installer named by the beta update feed', async () => {
  const cases = [
    ['windows', 'latest.yml', 'GFC-Setup-3.0.0-beta.9.exe'],
    ['macos', 'latest-mac.yml', 'GFC-3.0.0-beta.9-mac.dmg'],
    ['linux', 'latest-linux.yml', 'GFC-3.0.0-beta.9.AppImage'],
  ];
  for (const [platform, name, file] of cases) {
    const fetcher = async (url, options) => {
      if (url.endsWith(`/desktop-channel-beta/${name}`)) return feed('3.0.0-beta.9', file);
      assert.equal(options.method, 'HEAD');
      return new Response(null, { status: 302 });
    };
    assert.equal(await location(platform, fetcher), `${REPO}/releases/download/v3.0.0-beta.9/${file}`);
  }
});

test('falls back to the newest beta release that has the installer', async () => {
  const releases = [
    release('v3.0.0-beta.1', '2026-01-01T00:00:00Z', ['old.dmg']),
    release('v3.0.0-beta.3', '2026-01-03T00:00:00Z', ['new.exe']),
    release('v3.0.0-beta.2', '2026-01-02T00:00:00Z', ['middle.dmg']),
    release('v2.7', '2026-01-04T00:00:00Z', ['stable.dmg']),
  ];
  for (const broken of [new Response(null, { status: 404 }), feed('3.0.0-beta.9', 'missing.dmg')]) {
    const fetcher = async (url, options) => {
      if (url.startsWith('https://api.github.com/')) return Response.json(releases);
      return options.method === 'HEAD' ? new Response(null, { status: 404 }) : broken.clone();
    };
    assert.equal(await location('macos', fetcher), 'https://example.test/v3.0.0-beta.2/middle.dmg');
  }
});

test('sends people to the releases page when GitHub cannot be read', async () => {
  const response = await downloadRedirect(get, 'linux', async () => { throw new Error('offline'); });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), RELEASES_PAGE);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('rejects other methods', async () => {
  const response = await downloadRedirect(new Request(get.url, { method: 'POST' }), 'windows', async () => {
    throw new Error('rejected methods must not fetch');
  });
  assert.equal(response.status, 405);
});

test('the Worker answers platform links before asset handling', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  const response = await worker.fetch(get, {
    ASSETS: { fetch: async () => { throw new Error('assets must not be used'); } },
    APP_ORIGIN: 'https://app.gfcweather.com',
    CANONICAL_HOST: 'gfcweather.com',
    WWW_HOST: 'www.gfcweather.com',
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), RELEASES_PAGE);
});
