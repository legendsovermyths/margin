// Renders assets/icon.png and assets/icon-tinted.png (1024 px, opaque) from assets/icon-source.html.
import { chromium } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
await page.goto(`file://${join(assets, 'icon-source.html')}`);
await page.waitForLoadState('networkidle');
const icon = page.locator('.icon');
await icon.screenshot({ path: join(assets, 'icon.png'), omitBackground: false });
await page.evaluate(() => document.body.classList.add('tinted'));
await icon.screenshot({ path: join(assets, 'icon-tinted.png'), omitBackground: false });
await browser.close();
console.log('wrote icon.png and icon-tinted.png');
