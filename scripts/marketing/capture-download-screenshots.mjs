import { chromium } from '@playwright/test';
const browser = await chromium.launch({ headless: true });
for (const [name, viewport] of [['dl-desktop.png', { width: 1440, height: 900 }], ['dl-mobile.png', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.locator('[data-download-platform]').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-download-platform]')].some(a => a.href.includes('/releases/download/')));
  await page.screenshot({ path: `C:/Users/super/gfc-export-scratch/${name}` });
  await page.close();
}
await browser.close();
