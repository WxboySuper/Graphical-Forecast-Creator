import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite } from './build.mjs';
import { buildReleaseHtml } from './releases.mjs';
import { loadDownloads, renderDownloads, renderReleaseFallbacks, selectDesktopAssets } from '../../marketing/src/scripts/downloads.js';
import { escapeHtml, parseFrontMatter, renderTemplate } from './template.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');


const makeDownloadLinks = () => ['windows', 'linux', 'macos'].map((platform) => {
  const attributes = {};
  return {
    dataset: { downloadPlatform: platform },
    href: '',
    textContent: `Download ${platform}`,
    attributes,
    classList: { remove() {} },
    setAttribute(name, value) { attributes[name] = value; },
    removeAttribute(name) { delete attributes[name]; },
  };
});


describe('desktop download release selection', () => {
  it('skips drafts, mac-test tags, and releases without the requested platform asset', () => {
    const asset = (name, tag) => ({ name, browser_download_url: `https://example.test/${tag}/${name}` });
    const releases = [
      { tag_name: 'v9.0.0-beta.4', assets: [asset('GFC.AppImage', 'new')] },
      { tag_name: 'mac-test-2', assets: [asset('GFC.dmg', 'test')] },
      { tag_name: 'v9.0.0-beta.3', draft: true, assets: [asset('GFC.exe', 'draft')] },
      { tag_name: 'v9.0.0-beta.2', assets: [asset('GFC.exe', 'older'), asset('GFC.dmg', 'older')] },
    ];
    assert.deepEqual(selectDesktopAssets(releases), {
      windows: 'https://example.test/older/GFC.exe',
      linux: 'https://example.test/new/GFC.AppImage',
      macos: 'https://example.test/older/GFC.dmg',
    });
  });

  it('loads eligible assets and updates the platform download links', async () => {
    const links = makeDownloadLinks();
    global.document = { querySelectorAll: () => links };
    try {
      const result = await loadDownloads(async () => ({
        ok: true,
        json: async () => [{ tag_name: 'v2.7.0-beta.1', assets: [
          { name: 'GFC.exe', browser_download_url: 'https://example.test/gfc.exe' },
          { name: 'GFC.AppImage', browser_download_url: 'https://example.test/gfc.AppImage' },
          { name: 'GFC.dmg', browser_download_url: 'https://example.test/gfc.dmg' },
        ] }],
      }));
      renderDownloads(result);
      assert.deepEqual(links.map(({ href }) => href), [
        'https://example.test/gfc.exe', 'https://example.test/gfc.AppImage', 'https://example.test/gfc.dmg',
      ]);
    } finally {
      delete global.document;
    }
  });

  it('uses the releases page when the release lookup fails', async () => {
    const links = makeDownloadLinks();
    global.document = { querySelectorAll: () => links };
    try {
      await assert.rejects(loadDownloads(async () => ({ ok: false, status: 503 })), /returned 503/);
      renderReleaseFallbacks();
      assert.ok(links.every(({ href, textContent }) => href.endsWith('/releases') && textContent === 'View releases'));
    } finally {
      delete global.document;
    }
  });
});

describe('template engine', () => {
  it('escapes values, keeps raw values, and expands partials', () => {
    const html = renderTemplate('{{> p}} {{ a }} {{{ b }}}', { a: '<x>', b: '<y>' }, { p: '[{{ a }}]' });
    assert.equal(html, '[&lt;x&gt;] &lt;x&gt; <y>');
  });

  it('fails on missing values and partials instead of rendering blanks', () => {
    assert.throws(() => renderTemplate('{{ missing }}', {}), /Missing template value/);
    assert.throws(() => renderTemplate('{{> nope}}', {}), /Missing partial/);
  });

  it('parses front matter and escapes quotes', () => {
    const { meta, body } = parseFrontMatter('---\ntitle: A: B\npath: /x\n---\n<p>hi</p>');
    assert.deepEqual(meta, { title: 'A: B', path: '/x' });
    assert.equal(body, '<p>hi</p>');
    assert.equal(escapeHtml('"\''), '&quot;&#39;');
  });
});



describe('release data', () => {
  /** Renders release notes from a temporary releases.json holding the given text. */
  const render = (json) => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'gfc-releases-'));
    try {
      mkdirSync(path.join(root, 'marketing', 'src', 'data'), { recursive: true });
      writeFileSync(path.join(root, 'marketing', 'src', 'data', 'releases.json'), json);
      return buildReleaseHtml(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const release = (extra) => JSON.stringify([{ label: 'v9', title: 't', summary: 's', sections: [{ title: 'a', body: 'b' }], ...extra }]);

  it('escapes every release field so release data cannot inject markup', () => {
    const html = render(JSON.stringify([{ label: 'v9"><b>', title: '<script>alert(1)</script>', summary: '<img src=x onerror=alert(1)>', sections: [{ title: '<i>', body: '<u>', bullets: ['<s>'] }], improvements: [{ id: 'x', text: '<em>' }] }]));
    const lowered = html.toLowerCase();
    for (const tag of ['<script', '<img', '<b>', '<i>', '<u>', '<s>', '<em>']) assert.ok(!lowered.includes(tag), `${tag} must be escaped`);
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  });

  it('fails with readable messages for malformed data', () => {
    assert.throws(() => render(JSON.stringify([{ title: 'No label' }])), /releases.json entry 0 needs a string "label"/);
    assert.throws(() => render('{}'), /non-empty array/);
    assert.throws(() => render(release({ sections: [{ title: 'a', body: 'b', screenshots: 'oops' }] })), /screenshots must be an array/);
  });
});

describe('page front matter safety', () => {
  const build = (frontMatter) => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'gfc-fm-'));
    try {
      const src = path.join(root, 'marketing', 'src');
      for (const dir of ['pages', 'partials', 'data', 'styles', 'scripts']) mkdirSync(path.join(src, dir), { recursive: true });
      writeFileSync(path.join(src, 'data', 'site.json'), JSON.stringify({ siteUrl: 'https://example.test', description: 'd' }));
      writeFileSync(path.join(src, 'partials', 'layout.html'), '{{{ content }}}');
      writeFileSync(path.join(src, 'scripts', 'site.js'), '1');
      writeFileSync(path.join(src, 'scripts', 'theme.js'), '1');
      writeFileSync(path.join(src, 'pages', 'x.html'), ['---', ...frontMatter, '---', 'body'].join('\n'));
      for (const pkg of ['@fontsource-variable/bricolage-grotesque', '@fontsource/ibm-plex-mono', 'maplibre-gl']) {
        cpSync(path.join(ROOT, 'node_modules', pkg), path.join(root, 'node_modules', pkg), { recursive: true, dereference: true });
      }
      return buildSite({ root, outDir: path.join(root, 'out') });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('rejects parent segments and absolute values in routes, outputs, and markdown sources', () => {
    assert.throws(() => build(['title: x', 'path: /../evil']), /without ".." segments/);
    assert.throws(() => build(['title: x', 'path: /ok', 'output: ../../evil.html']), /output must be a relative path/);
    assert.throws(() => build(['title: x', 'path: /ok', 'markdown: ../secret.md']), /markdown must be a relative path/);
  });
});

describe('template substitution', () => {
  it('does not re-scan substituted values for tags', () => {
    assert.equal(renderTemplate('{{{ body }}}', { body: '{{ secret }}', secret: 'x' }), '{{ secret }}');
    assert.equal(renderTemplate('{{ body }}', { body: '{{{ secret }}}', secret: 'x' }), '{{{ secret }}}');
  });
});

describe('template lookups', () => {
  it('does not resolve inherited object members as values', () => {
    assert.throws(() => renderTemplate('{{ constructor }}', {}), /Missing template value/);
    assert.throws(() => renderTemplate('{{> toString}}', {}), /Missing partial/);
  });
});



describe('build safety', () => {
  it('refuses to clear the repository root, its parents, a filesystem root, or an unrelated folder', () => {
    assert.throws(() => buildSite({ root: ROOT, outDir: path.join(path.dirname(ROOT), 'unrelated-gfc-output') }), /Refusing to clear output directory/);
    assert.throws(() => buildSite({ root: ROOT, outDir: path.join(os.tmpdir(), 'not-ours', 'out') }), /Refusing to clear output directory/);
    assert.throws(() => buildSite({ root: ROOT, outDir: ROOT }), /Refusing to clear output directory/);
    assert.throws(() => buildSite({ root: ROOT, outDir: path.join(ROOT, 'marketing', 'src') }), /Refusing to clear output directory/);
    assert.throws(() => buildSite({ root: ROOT, outDir: path.dirname(ROOT) }), /Refusing to clear output directory/);
    assert.throws(() => buildSite({ root: ROOT, outDir: path.parse(ROOT).root }), /Refusing to clear output directory/);
  });
});

describe('marketing site build', () => {
  let outDir;
  let routes;

  before(() => {
    outDir = mkdtempSync(path.join(os.tmpdir(), 'gfc-marketing-'));
    routes = buildSite({ root: ROOT, outDir });
  });

  after(() => rmSync(outDir, { recursive: true, force: true }));

  const read = (file) => readFileSync(path.join(outDir, file), 'utf8');

  it('renders every expected page to a clean-URL index file', () => {
    for (const route of ['/', '/features', '/learn', '/learn/getting-started', '/learn/experienced', '/pricing', '/updates', '/about', '/contact', '/terms', '/privacy']) {
      assert.ok(routes.includes(route), `${route} was not built`);
      assert.ok(existsSync(path.join(outDir, route === '/' ? 'index.html' : `${route.slice(1)}/index.html`)), `${route} output missing`);
    }
    assert.ok(existsSync(path.join(outDir, '404.html')));
    assert.ok(!existsSync(path.join(outDir, '404', 'index.html')));
  });

  it('points app links at the app host and never at third-party CDNs', () => {
    const home = read('index.html');
    assert.match(home, /href="https:\/\/app\.gfcweather\.com"/);
    assert.doesNotMatch(home, /unpkg\.com/);
    for (const route of routes) {
      const file = route === '/404' ? '404.html' : route === '/' ? 'index.html' : `${route.slice(1)}/index.html`;
      assert.doesNotMatch(read(file), /\{\{/, `${route} has an unrendered placeholder`);
    }
  });

  it('keeps the flat version label and the contact address in shared content', () => {
    assert.match(read('contact/index.html'), /contact@gfcweather\.com/);
    assert.match(read('updates/index.html'), /A bigger forecast desk\./);
    assert.doesNotMatch(read('index.html'), /v1\.7\.8/);
  });

  it('shows the user testimonial with its attribution on the home page', () => {
    const home = read('index.html');
    assert.match(home, /<blockquote class="voice-q">/);
    assert.match(home, /<strong>Chris Ward<\/strong>/);
    assert.ok(home.includes('GFC has opened many doors for me'));
    assert.match(home, /<strong>Adler<\/strong>/);
    assert.ok(home.includes('far less buggy'));
  });

  it('renders legal pages from the repository policy files', () => {
    assert.match(read('terms/index.html'), /Terms of Service/);
    assert.match(read('privacy/index.html'), /Privacy/i);
  });

  it('writes a sitemap that excludes the 404 page and a robots file', () => {
    const sitemap = read('sitemap.xml');
    assert.ok(sitemap.includes('<loc>https://gfcweather.com/pricing/</loc>'));
    assert.doesNotMatch(sitemap, /404/);
    assert.match(read('robots.txt'), /Sitemap: https:\/\/gfcweather\.com\/sitemap\.xml/);
  });

  it('publishes an RFC 9116 security.txt with both contacts and a future expiry', () => {
    const txt = read('.well-known/security.txt');
    assert.match(txt, /^Contact: mailto:security@gfcweather\.com$/m);
    assert.match(txt, /^Contact: https:\/\/github\.com\/WxboySuper\/Graphical-Forecast-Creator\/security\/advisories\/new$/m);
    assert.match(txt, /^Policy: .*SECURITY\.md$/m);
    assert.match(txt, /^Canonical: https:\/\/gfcweather\.com\/\.well-known\/security\.txt$/m);
    const expires = /^Expires: (.+)$/m.exec(txt)?.[1];
    assert.ok(expires && Date.parse(expires) > Date.now() + 300 * 24 * 60 * 60 * 1000, 'Expires must be about a year out');
    assert.match(read('contact/index.html'), /security@gfcweather\.com/);
  });

  it('fingerprints CSS and scripts under /assets/h/', () => {
    assert.match(read('index.html'), /href="\/assets\/h\/site\.[0-9a-f]{10}\.css"/);
    assert.match(read('index.html'), /src="\/assets\/h\/site\.[0-9a-f]{10}\.js"/);
    assert.match(read('index.html'), /<script type="module" src="\/assets\/h\/downloads\.[0-9a-f]{10}\.js"><\/script>/);
    assert.doesNotMatch(read('pricing/index.html'), /downloads\./);
  });

  it('renders clean middle-dot download labels and repository release links', () => {
    const home = read('index.html');
    assert.ok(home.includes('Windows · Beta'));
    assert.ok(home.includes('Linux · Beta'));
    assert.ok(home.includes('macOS · Beta · Unsigned'));
    assert.doesNotMatch(home, /Â·/);
    assert.equal((home.match(/href="https:\/\/github\.com\/[^"/]+\/[^"/]+\/releases"/g) ?? []).length, 3);
  });

  it('renders the homepage search copy, social tags, and section keyword lines', () => {
    const home = read('index.html');
    const title = 'Graphical Forecast Creator: Make Your Own Weather Forecast';
    const description = 'Make your own weather forecast, free. Draw it on a map, write your discussion, track radar and alerts, and verify how it held up. For anyone, at any skill level.';
    assert.ok(home.includes(`<title>${title}</title>`));
    assert.ok(home.includes(`<meta name="description" content="${description}">`));
    assert.ok(home.includes(`<meta property="og:title" content="${title}">`));
    assert.ok(home.includes(`<meta property="og:description" content="${description}">`));
    assert.ok(home.includes(`<meta name="twitter:title" content="${title}">`));
    assert.ok(home.includes(`<meta name="twitter:description" content="${description}">`));
    assert.ok(home.includes('<h1><span>The place to</span> <span class="light">make forecasts.</span></h1>'));
    assert.ok(home.includes('<p class="sub">Free weather forecasting tools for everyone, at any skill level.</p>'));
    const keywords = [
      ['Forecast outlook types', 'Pick the day. Pick the product.'],
      ['Draw a weather forecast map', 'Draw it on the map.'],
      ['Write a forecast discussion', 'Explain your reasoning.'],
      ['Live radar, satellite and alerts', 'Monitor the day.'],
      ['Forecast verification', 'See what held up.'],
      ['Weather forecasting for every skill level', 'Built for your first forecast and your hundredth.'],
    ];
    for (const [keyword, heading] of keywords) {
      assert.match(home, new RegExp(`<div class="eyebrow keyword">${keyword}</div>\\s*<h2`), `${keyword} keyword line is missing`);
      assert.ok(home.includes(`>${heading}</h2>`), `${heading} heading changed`);
    }
    assert.doesNotMatch(home, /for weather people/i);
    assert.doesNotMatch(home, /\bmaker\b/i);
  });

  it('minifies the emitted stylesheet and scripts', () => {
    const home = read('index.html');
    const cssHref = /href="(\/assets\/h\/site\.[0-9a-f]{10}\.css)"/.exec(home)?.[1];
    const jsHref = /src="(\/assets\/h\/site\.[0-9a-f]{10}\.js)"/.exec(home)?.[1];
    const css = read(cssHref.slice(1));
    const js = read(jsHref.slice(1));
    assert.match(css, /^@font-face\{font-family:Bricolage Grotesque/);
    assert.ok(!css.includes('\n'), 'stylesheet should be on one line');
    assert.ok(!js.includes('/* Shared behavior'), 'script comments should be stripped');
    assert.ok(!js.includes('\n  const root'), 'script indentation should be removed');
  });

  it('keeps MapLibre CSS and JS out of the initial homepage load', () => {
    const home = read('index.html');
    assert.doesNotMatch(home, /<link[^>]+href="\/assets\/h\/maplibre-[^"]+"/);
    const moduleUrl = /data-maplibre-module="([^"]+)"/.exec(home)?.[1];
    const cssUrl = /data-maplibre-css="([^"]+)"/.exec(home)?.[1];
    assert.match(moduleUrl ?? '', /^\/assets\/h\/maplibre-[^/]+\/maplibre-gl\.mjs$/);
    assert.match(cssUrl ?? '', /^\/assets\/h\/maplibre-[^/]+\/maplibre-gl\.css$/);
    assert.ok(existsSync(path.join(outDir, ...moduleUrl.slice(1).split('/'))));
    assert.ok(existsSync(path.join(outDir, ...cssUrl.slice(1).split('/'))));
  });
});
