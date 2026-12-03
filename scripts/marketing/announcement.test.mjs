import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { buildSite } from './build.mjs';

test('renders the timed GFC 2.2 announcement and its shared runtime on every marketing page', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'gfc-announcement-'));
  try {
    const routes = buildSite({ outDir });
    for (const route of routes) {
      const file = route === '/404' ? '404.html' : route === '/' ? 'index.html' : `${route.slice(1)}/index.html`;
      const html = readFileSync(path.join(outDir, file), 'utf8');
      assert.match(html, /data-id="gfc-v22-launch-dec-2026"/);
      assert.match(html, /data-expires="2026-12-07T05:59:59Z"/);
      assert.match(html, /GFC 2\.2 is live/);
      assert.ok(html.includes('href="https://gfcweather.com/updates/">See what’s new</a>'));
      assert.match(html, /assets\/h\/announcement\.[a-f0-9]+\.js/);
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
