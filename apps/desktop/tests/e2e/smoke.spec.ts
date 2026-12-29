import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

const root = resolve(__dirname, '../..');
const shots = join(root, 'test-results', 'screens');

test('import a PGN, review it and see the report', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'margin-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: userData } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: join(shots, '1-library-empty.png') });

  // Use the fast preset for the test.
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Fast/ }).click();
  await page.screenshot({ path: join(shots, '2-settings.png') });
  await page.getByRole('link', { name: 'Library' }).click();

  const fixture = JSON.parse(readFileSync(join(root, '../../packages/core/fixtures/chesscom-game.json'), 'utf8'));
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(fixture.pgn);
  await page.screenshot({ path: join(shots, '3-paste.png') });
  await page.getByRole('button', { name: 'Add to library' }).click();
  await expect(page.locator('.game-row').nth(1)).toBeVisible();
  await page.screenshot({ path: join(shots, '4-library.png') });

  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('.review-players')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(shots, '5-review-progress.png') });
  await expect(page.locator('.figure-value').first()).toBeVisible({ timeout: 180_000 });
  await expect(page.locator('.figure-value').first()).not.toHaveText('–');

  await expect(page.locator('.report-headline')).toHaveText(/\.$/, { timeout: 180_000 });

  // A move plays the recording of a piece.
  await page.evaluate(() => {
    const w = globalThis as unknown as { heard: number[]; AudioBufferSourceNode: { prototype: { start(at?: number): void; buffer: { duration: number } } } };
    w.heard = [];
    const { start } = w.AudioBufferSourceNode.prototype;
    w.AudioBufferSourceNode.prototype.start = function (at) {
      w.heard.push(this.buffer.duration);
      start.call(this, at);
    };
  });
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { heard: number[] }).heard.length)).toBeGreaterThan(0);
  await page.keyboard.press('ArrowLeft');

  // Walk to the first mistake: the coach bubble names the move and its class.
  await page.keyboard.press('n');
  await page.waitForTimeout(400);
  await expect(page.locator('.coach-headline')).toHaveText(/ is (an inaccuracy|a mistake|a miss|a blunder)$/);
  await expect(page.locator('.coach-text')).not.toBeEmpty();
  // Show idea draws on the board; Next jumps to a key moment.
  if (await page.getByRole('button', { name: 'Show idea' }).isVisible()) {
    await page.keyboard.press('i');
    await expect(page.getByRole('button', { name: 'Hide idea' })).toBeVisible();
  }
  const before = await page.locator('.coach-headline').textContent();
  if (await page.getByRole('button', { name: 'Next', exact: true }).isVisible()) {
    await page.keyboard.press('Enter');
    await expect(page.locator('.coach-headline')).not.toHaveText(before ?? '');
  }
  await page.keyboard.press('n');
  await page.screenshot({ path: join(shots, '6-review.png') });
  await page.screenshot({ path: join(shots, '7-review-full.png'), fullPage: true });
  await page.locator('.review').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, '8-report.png') });
  for (const tab of ['Key moments', 'Tactics', 'Time', 'Material', 'Endgame']) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(shots, `9-tab-${tab.replace(' ', '-').toLowerCase()}.png`) });
  }
  await page.locator('.review').evaluate((el) => el.scrollTo(0, 0));
  await page.getByRole('button', { name: /Retry mistakes/ }).click();
  await expect(page.getByText('Find the better move')).toBeVisible();
  await page.screenshot({ path: join(shots, '10-retry.png') });
  await page.getByRole('button', { name: 'Back to review' }).click();

  // Right-drag draws your own arrow; it belongs to the position and clears on the next move.
  await page.keyboard.press('Home');
  const mine = page.locator('.review-board svg line[stroke="#2F7D3A"]');
  await rightDrag(page, 'g1', 'f3');
  await expect(mine).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(mine).toHaveCount(0);

  // Try a move that was not played (the game went 1. e4): the board leaves the game.
  await page.keyboard.press('Home');
  await clickMove(page, 'd2', 'd4');
  await expect(page.locator('.xp-title')).toContainText('Exploring');
  await expect(page.locator('.coach')).toHaveCount(0);
  await expect(page.locator('.xp-move')).toHaveText(['1.d4']);
  await expect(page.locator('.board-col.is-exploring')).toBeVisible();
  await expect(page.locator('.mp-line-eval')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: join(shots, '10b-explore.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('.xp-title')).toHaveCount(0);
  await expect(page.locator('.start')).toBeVisible();
  // Playing the game's own move just steps forward in the game.
  await clickMove(page, 'e2', 'e4');
  await expect(page.locator('.xp-title')).toHaveCount(0);
  await expect(page.locator('.ss-move.is-current')).toHaveText('e4');

  // The line goes to the analysis board as a variation, and back again.
  await page.keyboard.press('Home');
  await clickMove(page, 'd2', 'd4');
  await page.getByRole('button', { name: 'Open in analysis board' }).click();
  await expect(page.locator('.review-players')).toContainText('EirikGu66 – MagnusCarlsen');
  await expect(page.locator('.tree-var .tm.is-current')).toHaveText('1.d4');
  await page.getByRole('button', { name: 'Back to review' }).click();
  await expect(page.locator('.start')).toBeVisible();

  await app.close();
});

// Network test against the live chess.com API: CHESSCOM_USER=<name> npx playwright test -g chess.com
test('import from chess.com by username and review the newest game', async () => {
  const user = process.env.CHESSCOM_USER;
  test.skip(!user, 'set CHESSCOM_USER to run');
  const userData = mkdtempSync(join(tmpdir(), 'margin-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: userData } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel('chess.com username').fill(user!);
  await page.getByRole('button', { name: 'Import games' }).click();
  await expect(page.locator('.import-status')).toContainText(/new game/, { timeout: 120_000 });
  await page.screenshot({ path: join(shots, '11-chesscom-library.png') });
  const rows = page.locator('.game-scroll .game-row');
  expect(await rows.count()).toBeGreaterThan(0);
  await rows.first().click();
  await expect(page.locator('.figure-value').first()).toBeVisible({ timeout: 200_000 });
  await page.keyboard.press('n');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, '12-chesscom-review.png') });
  await page.getByRole('link', { name: 'Library' }).click();
  // The review goes on after leaving it.
  await expect(rows.first().locator('.num')).not.toHaveText('–', { timeout: 120_000 });
  await page.screenshot({ path: join(shots, '13-chesscom-library-after.png') });
  await app.close();
});

/** Centre of a square on the Review board, in page pixels (White at the bottom). */
async function squareAt(page: Page, sq: string): Promise<[number, number]> {
  const box = (await page.locator('.review-board .board').boundingBox())!;
  const f = sq.charCodeAt(0) - 97;
  const r = Number(sq[1]) - 1;
  return [box.x + ((f + 0.5) * box.width) / 8, box.y + ((7 - r + 0.5) * box.height) / 8];
}

/** Click-move on the Review board. */
async function clickMove(page: Page, from: string, to: string): Promise<void> {
  for (const sq of [from, to]) await page.mouse.click(...(await squareAt(page, sq)));
}

/** Right-drag from one square to another, as when drawing an arrow. */
async function rightDrag(page: Page, from: string, to: string): Promise<void> {
  const [a, b] = [await squareAt(page, from), await squareAt(page, to)];
  await page.mouse.move(...a);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(...b, { steps: 6 });
  await page.mouse.up({ button: 'right' });
}
