/// <reference lib="dom" />
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

const root = resolve(__dirname, '../..');

// White can queen at once, and lets the bishop cover a8 instead.
const PGN = `[White "Me"]
[Black "Them"]
[Result "*"]
[SetUp "1"]
[FEN "8/P4pk1/6p1/5b1p/7P/5PP1/6K1/8 w - - 0 1"]

1. Kf2 Be6 2. Ke3 Bd5 3. Kd4 Ba8 4. Ke5 *`;

test('retry accepts a promotion, and a review by an older version is brought up to date', async () => {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'margin-e2e-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Fast/ }).click();
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(PGN);
  await page.getByRole('button', { name: 'Add to library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('.figure-value').first()).not.toHaveText('–', { timeout: 60_000 });

  await page.getByRole('button', { name: /Retry mistakes/ }).click();
  await expect(page.getByText('Find the better move')).toBeVisible();
  await clickMove(page, 'a7', 'a8');
  await page.locator('.promo').getByTitle('Q').click();
  await expect(page.locator('.retry-verdict')).toContainText('Correct. a8=Q rates', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Back to review' }).click();

  // Make the stored review look like version 1's, then start again and open the game.
  const url = page.url();
  await page.getByRole('link', { name: 'Library' }).click();
  await engineRow(page, { passVersion: 1, stamp: 'v1|old' });
  expect((await engineRow(page)).passVersion).toBe(1);
  await page.reload();
  await page.locator('.game-scroll .game-row').first().click();
  await expect.poll(async () => (await engineRow(page)).passVersion, { timeout: 60_000 }).toBeGreaterThan(1);
  await expect(page.locator('.figure-value').first()).not.toHaveText('–', { timeout: 60_000 });
  expect(page.url()).toBe(url);
  await app.close();
});

/** Read the only game's stored engine pass, changing it first if asked. */
function engineRow(page: Page, change?: Record<string, unknown>): Promise<{ passVersion: number }> {
  return page.evaluate(async (change) => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => /margin/i.test(n))!;
    const db = await done(indexedDB.open(name));
    try {
      const store = db.transaction('annotations', 'readwrite').objectStore('annotations');
      const row = (await done(store.getAll())).find((r) => r.passId === 'engine');
      if (change) await done(store.put({ ...row, ...change }));
      return { passVersion: row.passVersion };
    } finally {
      db.close();
    }
  }, change);
}

async function clickMove(page: Page, from: string, to: string): Promise<void> {
  const box = (await page.locator('.review-board .board').boundingBox())!;
  for (const sq of [from, to]) {
    await page.mouse.click(box.x + ((sq.charCodeAt(0) - 96.5) * box.width) / 8, box.y + ((8.5 - Number(sq[1])) * box.height) / 8);
  }
}
