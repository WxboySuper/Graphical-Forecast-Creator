import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { test, expect } from '@playwright/test';

const ROOT = process.cwd();

test.describe.configure({ mode: 'serial' });

/** Returns an unused localhost port for the marketing preview server. */
const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const address = probe.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    probe.close(() => (port ? resolve(port) : reject(new Error('No free port'))));
  });
});

/** Starts the built marketing preview server and resolves once it is listening. */
const startPreview = (port: number): Promise<ChildProcess> => new Promise((resolve, reject) => {
  const server = spawn(process.execPath, ['scripts/marketing/preview.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const timer = setTimeout(() => { server.kill(); reject(new Error('Marketing preview timed out')); }, 15000);
  server.on('error', (error) => { clearTimeout(timer); reject(error); });
  server.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Marketing preview exited early (${code})`)); });
  server.stdout?.on('data', (chunk) => {
    if (!String(chunk).includes('Marketing preview')) return;
    clearTimeout(timer);
    resolve(server);
  });
});

let preview: ChildProcess | undefined;
let baseUrl = '';

test.beforeAll(async () => {
  execFileSync(process.execPath, ['scripts/marketing/build.mjs'], { cwd: ROOT, stdio: 'pipe' });
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  preview = await startPreview(port);
});

test.afterAll(() => { preview?.kill(); });

test('marketing homepage loads MapLibre only after load and near a map', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      addEventListener('load', () => { (window as unknown as { __loadAt: number }).__loadAt = performance.now(); }, { once: true });
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('load');
    await expect.poll(() => page.locator('.maplibregl-map').count()).toBeGreaterThan(0);
    await expect.poll(() => page.locator('link[rel="stylesheet"][data-maplibre]').count()).toBe(1);
    await page.waitForTimeout(300);

    const resources = await page.evaluate(() => ({
      loadAt: (window as unknown as { __loadAt?: number }).__loadAt ?? 0,
      maplibre: performance.getEntriesByType('resource')
        .filter((entry) => /maplibre-gl\.(?:mjs|css)/.test(entry.name))
        .map((entry) => ({ name: entry.name, startTime: entry.startTime })),
    }));
    expect(resources.loadAt).toBeGreaterThan(0);
    expect(resources.maplibre.filter((entry) => entry.name.endsWith('/maplibre-gl.mjs'))).toHaveLength(1);
    expect(resources.maplibre.filter((entry) => entry.name.endsWith('/maplibre-gl.css'))).toHaveLength(1);
    for (const entry of resources.maplibre) {
      expect(entry.startTime).toBeGreaterThanOrEqual(resources.loadAt - 1);
    }
    expect(await page.locator('link[rel="stylesheet"][data-maplibre]').count()).toBe(1);
  } finally {
    await context.close();
  }
});

test('marketing homepage waits to load MapLibre until a map is near the viewport', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      addEventListener('load', () => {
        document.documentElement.style.scrollBehavior = 'auto';
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);

    const before = await page.evaluate(() => ({
      scrollY: window.scrollY,
      maplibre: performance.getEntriesByType('resource')
        .filter((entry) => /maplibre-gl\.(?:mjs|css)/.test(entry.name))
        .map((entry) => entry.name),
    }));
    expect(before.scrollY).toBeGreaterThan(0);
    expect(before.maplibre).toHaveLength(0);

    await page.locator('#storyBox').scrollIntoViewIfNeeded();
    await expect.poll(() => page.locator('.maplibregl-map').count()).toBeGreaterThan(0);
    const after = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter((entry) => /maplibre-gl\.(?:mjs|css)/.test(entry.name))
      .map((entry) => entry.name));
    expect(after.filter((name) => name.endsWith('/maplibre-gl.mjs'))).toHaveLength(1);
    expect(after.filter((name) => name.endsWith('/maplibre-gl.css'))).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test('marketing homepage falls back to loading MapLibre without IntersectionObserver', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(window, 'IntersectionObserver', { value: undefined, configurable: true });
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('load');
    await expect.poll(() => page.locator('.maplibregl-map').count()).toBeGreaterThan(0);

    const moduleCount = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter((entry) => entry.name.endsWith('/maplibre-gl.mjs')).length);
    expect(moduleCount).toBe(1);
  } finally {
    await context.close();
  }
});

test('marketing homepage keeps the static illustration when the MapLibre stylesheet fails', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.route('**/maplibre-gl.css', (route) => route.abort());
    const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/maplibre-gl.css'));
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await failed;
    await page.waitForTimeout(2000);
    expect(await page.locator('.maplibregl-map').count()).toBe(0);
  } finally {
    await context.close();
  }
});
