/// <reference lib="dom" />
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

const root = resolve(__dirname, '../..');
const GAMES = JSON.parse(readFileSync(resolve(root, '../../packages/core/fixtures/chesscom-recent-12.json'), 'utf8')) as { url: string; pgn: string }[];

test('a review opens with what decided the game, walks through its moments, and brings missed ones back', async () => {
  test.setTimeout(240_000);
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'margin-e2e-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Fast/ }).click();
  const user = page.locator('.set-row').filter({ hasText: 'chess.com username' }).locator('input');
  await user.fill('anibitte');
  await user.press('Enter');
  await user.blur();
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(GAMES.find((g) => g.url.endsWith('4712'))!.pgn);
  await page.getByRole('button', { name: 'Add to library' }).click();
  await page.locator('.game-scroll .game-row').first().click();

  const go = page.getByRole('button', { name: /^Go through \d moments$/ });
  await expect(go).toBeVisible({ timeout: 180_000 });
  // How the game went, without naming a move.
  await expect(page.locator('.start-story')).toHaveText(/\.$/);
  expect(await page.locator('.start-story, .start-text').allTextContents().then((x) => x.join(' '))).not.toMatch(/\b[a-h][1-8]\b/);
  await expect(page.locator('.start')).toContainText('at your level');

  // By keyboard: find the first one, look at the others, finish.
  await page.keyboard.press('Enter');
  await expect(page.getByText('Moment 1 of 3')).toBeVisible();
  await expect(page.locator('.coach-bubble')).toHaveCount(0);
  await clickMove(page, 'c7', 'c6');
  await expect(page.locator('.retry-verdict')).toContainText('Correct. c6', { timeout: 30_000 });
  await expect(page.locator('.coach-bubble')).toContainText('a5 is a mistake');
  await expect(page.locator('.coach-tip')).toContainText('Next time:');
  await page.keyboard.press('1');
  await expect(page.getByRole('button', { name: "Didn't see it" })).toHaveAttribute('aria-pressed', 'true');
  for (const n of [2, 3]) {
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Moment ${n} of 3`)).toBeVisible();
    await page.keyboard.press('s');
    await expect(page.locator('.coach-bubble')).toBeVisible();
  }
  // Going back and forth shows the answers again, and saves nothing twice.
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByText('Moment 2 of 3')).toBeVisible();
  await expect(page.locator('.coach-bubble')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Moment 3 of 3')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.guide-end')).toContainText('You found 1 of 3');
  await expect(page.locator('.guide-end')).toContainText('back tomorrow');
  const saved = await stored(page);
  expect(saved.attempts).toHaveLength(3);
  expect(saved.attempts.map((a) => a.solved)).toContain(true);
  expect(saved.attempts.find((a) => a.solved)?.because).toBe('unseen');
  expect(saved.review.length).toBe(saved.attempts.filter((a) => !a.solved).length);
  expect(saved.review.length).toBeGreaterThan(0);

  // Why is this side better? It opens, and says something about the position on the board.
  await page.getByRole('button', { name: 'Back to the game' }).click();
  await page.keyboard.press('w');
  await expect(page.locator('.why-points li').first()).toBeVisible();
  await page.keyboard.press('w');
  // What's the threat? On the opponent's turn, what they can play.
  await page.keyboard.press('x');
  await expect(page.locator('.why [role=status]')).toHaveText('Your opponent can play Qxd5+, which wins the pawn on d5.', { timeout: 30_000 });
  await page.keyboard.press('x');

  // A picture on the clipboard, and a report kept in Settings.
  await page.getByRole('button', { name: 'Copy as image' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readImage().getSize())).toMatchObject({ width: 1080 });
  await page.getByRole('button', { name: 'This looks wrong' }).click();
  await page.keyboard.type('a5 was fine');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved in Settings, under Reports')).toBeVisible();

  // One game is no pattern.
  await page.getByRole('link', { name: 'You' }).click();
  await expect(page.getByText('Review a few more games, and Margin picks')).toBeVisible();
  await page.getByRole('tab', { name: 'Statistics' }).click();
  await expect(page.locator('.you-stats')).toContainText('1 game, 1 reviewed');
  await page.getByRole('tab', { name: 'How you play' }).click();
  await expect(page.getByText('Review 10 games to see how you play')).toBeVisible();
  await page.getByRole('tab', { name: 'Patterns' }).click();
  await expect(page.getByText('Review 4 more games to see what keeps coming back')).toBeVisible();

  // With trying first turned off, the answer is there at once.
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.locator('.set-row').filter({ hasText: 'Reports' })).toContainText('One move');
  await page.locator('.set-row').filter({ hasText: 'Try before the answer' }).getByRole('radio', { name: 'Off' }).click();
  await page.getByRole('link', { name: 'Library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await go.click();
  await expect(page.locator('.coach-bubble')).toContainText('a5 is a mistake');
  await app.close();
});

function stored(page: Page): Promise<{ attempts: { solved: boolean; because?: string }[]; review: unknown[] }> {
  return page.evaluate(async () => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => /margin/i.test(n))!;
    const db = await done(indexedDB.open(name));
    try {
      const tx = db.transaction(['puzzleAttempts', 'puzzleReview']);
      return { attempts: await done(tx.objectStore('puzzleAttempts').getAll()), review: await done(tx.objectStore('puzzleReview').getAll()) };
    } finally {
      db.close();
    }
  });
}

/** On a board seen from Black's side. */
async function clickMove(page: Page, from: string, to: string): Promise<void> {
  const box = (await page.locator('.review-board .board').boundingBox())!;
  for (const sq of [from, to]) {
    await page.mouse.click(box.x + ((104.5 - sq.charCodeAt(0)) * box.width) / 8, box.y + ((Number(sq[1]) - 0.5) * box.height) / 8);
  }
}
