import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite } from './build.mjs';
import { buildReleaseHtml } from './releases.mjs';
import { escapeHtml, parseFrontMatter, renderTemplate } from './template.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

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
      writeFileSync(path.join(src, 'partials', 'pricing-premium-cta.html'), '');
      writeFileSync(path.join(src, 'partials', 'pricing-trial-cta.html'), '');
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
    routes = buildSite({ root: ROOT, outDir, env: {} });
  });

  after(() => rmSync(outDir, { recursive: true, force: true }));

  const read = (file) => readFileSync(path.join(outDir, file), 'utf8');

  it('shows the trial on the default pricing page', () => {
    const pricing = read('pricing/index.html');
    assert.ok(pricing.includes('Try Premium free for one month. No card needed to start.'));
    assert.ok(pricing.includes('<a class="btn btn-primary" href="https://app.gfcweather.com/account">Try for Free</a>'));
    assert.ok(pricing.includes('Is there a free trial of Premium?'));
  });

  it('hides the trial when the pricing build explicitly disables it', () => {
    const disabledOutDir = mkdtempSync(path.join(os.tmpdir(), 'gfc-marketing-'));
    try {
      for (const value of ['false', '']) {
        buildSite({ root: ROOT, outDir: disabledOutDir, env: { PREMIUM_TRIAL_ENABLED: value } });
        const pricing = readFileSync(path.join(disabledOutDir, 'pricing/index.html'), 'utf8');
        assert.doesNotMatch(pricing, /trial/i);
        assert.ok(pricing.includes('<a class="btn btn-primary" href="https://app.gfcweather.com/account">Upgrade in your account</a>'));
        assert.doesNotMatch(pricing, /Try for Free|plan-cta/);
      }
    } finally {
      rmSync(disabledOutDir, { recursive: true, force: true });
    }
  });

  it('adds the trial note and first pricing FAQ only as part of the enabled pricing page', () => {
    const enabledOutDir = mkdtempSync(path.join(os.tmpdir(), 'gfc-marketing-'));
    try {
      buildSite({ root: ROOT, outDir: enabledOutDir, env: { PREMIUM_TRIAL_ENABLED: 'true' } });
      const pricing = readFileSync(path.join(enabledOutDir, 'pricing/index.html'), 'utf8');
      const premiumPlan = /<article class="plan featured reveal">([\s\S]*?)<\/article>/.exec(pricing)?.[1];
      assert.ok(premiumPlan?.includes('Try Premium free for one month. No card needed to start.'));
      assert.ok(premiumPlan?.includes('<a class="btn btn-primary" href="https://app.gfcweather.com/account">Try for Free</a>'));
      assert.ok(premiumPlan?.includes('<a class="btn btn-ghost" href="https://app.gfcweather.com/account">Upgrade in your account</a>'));
      assert.ok(premiumPlan.indexOf('>Try for Free</a>') < premiumPlan.indexOf('>Upgrade in your account</a>'));
      assert.ok(!premiumPlan?.includes('btn btn-primary" href="https://app.gfcweather.com/account">Upgrade in your account'));
      const firstQuestion = /<div class="faqlist">\s*<div class="qa"><button[^>]+>([^<]+)/.exec(pricing)?.[1];
      assert.equal(firstQuestion, 'Is there a free trial of Premium?');
      assert.ok(pricing.includes('Yes. You can try Premium free for one month, and no card is required to start. If you already plan to renew, you can choose to add a card. Nothing is charged unless you add a card. If you do not add a card, the trial pauses when the month ends. Your saved custom products stay, but new saves and edits lock until you add a card. Each account and each verified email can use one trial. Existing customers can use a trial too.'));
      assert.doesNotMatch(readdirSync(enabledOutDir, { recursive: true }).join('\n'), /pricing-trial/i);
    } finally {
      rmSync(enabledOutDir, { recursive: true, force: true });
    }
  });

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

  it('keeps installers on /download and only a link to it on the home page', () => {
    const home = read('index.html');
    assert.match(home, /<section class="section wrap" id="download"/);
    assert.match(home, /href="\/download\/"/);
    assert.doesNotMatch(home, /data-download-platform|releases\/download|\/download\/(windows|macos|linux)|\.exe|\.dmg|AppImage/);
    assert.doesNotMatch(home, /downloads\.[0-9a-f]{10}\.js|type="module"/);
    const download = read('download/index.html');
    for (const platform of ['windows', 'macos', 'linux']) assert.ok(download.includes(`href="/download/${platform}"`), `${platform} link is missing`);
    assert.match(download, /<h1>Get GFC for your computer\.<\/h1>/);
    assert.match(download, /id="faq"/);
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
