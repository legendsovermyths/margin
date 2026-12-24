import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

// Regenerates the README screenshots in docs/screenshots.
//   MARGIN_SCREENSHOTS=1 VERTEX_AI_SERVICE_ACCOUNT=... npx playwright test tests/e2e/screenshots.spec.ts
const root = resolve(__dirname, '../..');
const out = join(root, 'docs', 'screenshots');
test.skip(!process.env.MARGIN_SCREENSHOTS || !process.env.VERTEX_AI_SERVICE_ACCOUNT, 'needs MARGIN_SCREENSHOTS and VERTEX_AI_SERVICE_ACCOUNT');

async function square(page: Page, key: string) {
  const box = (await page.locator('.an-board-wrap .board').boundingBox())!;
  const s = box.width / 8;
  return { x: box.x + (key.charCodeAt(0) - 97 + 0.5) * s, y: box.y + (8 - Number(key[1]) + 0.5) * s };
}

test('README screenshots', async () => {
  test.setTimeout(900_000);
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 920 });

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.locator('.set-row').filter({ hasText: 'Reword with a model' }).getByRole('radio', { name: 'On' }).click();
  const user = page.locator('.set-row').filter({ hasText: 'chess.com username' }).locator('input');
  await user.fill('anibitte');
  await user.blur();

  // A real game: review it and wait for the coach.
  await page.getByRole('link', { name: 'Library' }).click();
  const fx = JSON.parse(readFileSync(join(root, '../../packages/core/fixtures/chesscom-lowrated-4.json'), 'utf8'));
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(fx.pgn);
  await page.getByRole('button', { name: 'Add to library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('.coach-story-text')).toBeVisible({ timeout: 600_000 });

  // 3...Bd6: develops, but blocks the d-pawn. Wait for the coach's own wording.
  await page.keyboard.press('ArrowUp');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  const template = await page.locator('.coach-text').innerText();
  await expect(page.locator('.coach-text')).not.toHaveText(template, { timeout: 240_000 }).catch(() => undefined);
  await page.keyboard.press('i');
  await page.waitForTimeout(800);
  // The review scrolls inside its own container: put every scrolled element back at the top.
  await page.evaluate(() => {
    const doc = (globalThis as unknown as { document: { querySelectorAll(s: string): ArrayLike<{ scrollTop: number }> } }).document;
    for (const el of Array.from(doc.querySelectorAll('*'))) if (el.scrollTop > 0) el.scrollTop = 0;
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, 'review.png') });

  await page.getByRole('tab', { name: 'Report' }).click();
  await page.locator('.review-tabs').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(out, 'report.png') });

  // A puzzle, revealed, with its explanation.
  await page.getByRole('link', { name: 'Tactics' }).click();
  await page.getByRole('tab', { name: 'Practice' }).click();
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('.tt-msg')).toContainText(/find the best move/i, { timeout: 30_000 });
  await page.getByRole('button', { name: /Show solution/ }).click();
  await expect(page.locator('.tt-why p').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.tt-why')).not.toContainText('Checking with the engine', { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(out, 'tactics.png') });

  // The analysis board with the live engine.
  await page.getByRole('link', { name: 'Analysis' }).click();
  for (const [a, b] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5']]) {
    const p = await square(page, a!);
    const q = await square(page, b!);
    await page.mouse.click(p.x, p.y);
    await page.mouse.click(q.x, q.y);
    await page.waitForTimeout(150);
  }
  await expect(page.locator('.ap-line').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: join(out, 'analysis.png') });
  await app.close();
});
