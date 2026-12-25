import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { chromium } from '@playwright/test';

const root = normalize('C:/Users/super/w-download/marketing/dist');
const output = 'C:/Users/super/gfc-export-scratch';
const mime = { '.css': 'text/css', '.html': 'text/html', '.ico': 'image/x-icon', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
if (!existsSync(join(root, 'index.html'))) throw new Error(`Marketing build not found at ${root}`);

const server = createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = normalize(join(root, relative));
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ headless: true });
  const address = server.address();
  for (const [name, viewport] of [['dl-desktop.png', { width: 1440, height: 900 }], ['dl-mobile.png', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#download').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-download-platform]')].some((link) => /\/releases\/download\//.test(link.href)));
    await page.screenshot({ path: join(output, name), fullPage: false });
    await page.close();
  }
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
