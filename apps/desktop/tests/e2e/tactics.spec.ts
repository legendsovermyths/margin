import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';
const root = resolve(__dirname, '../..');
const shots = join(root, 'test-results', 'screens');

async function click(page: Page, key: string, orientation: 'white' | 'black') {
  const box = (await page.locator('.tt-board .board').boundingBox())!;
  const s = box.width / 8;
  let f = key.charCodeAt(0) - 97;
  let r = Number(key[1]) - 1;
  if (orientation === 'black') {
    f = 7 - f;
    r = 7 - r;
  }
  await page.mouse.click(box.x + (f + 0.5) * s, box.y + (7 - r + 0.5) * s);
}

test('tactics: rated miss, retry and solve, progress and review queue', async () => {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Tactics' }).click();
  await expect(page.locator('.tt-count')).toContainText('puzzles match', { timeout: 20_000 });
  await page.screenshot({ path: join(shots, '40-tactics-setup.png') });
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('.tt-msg')).toContainText(/find the best move/i, { timeout: 15_000 });
  await page.screenshot({ path: join(shots, '41-tactics-solving.png') });

  // Reveal: a rated miss.
  await page.getByRole('button', { name: /Show solution/ }).click();
  await expect(page.locator('.tt-delta')).toBeVisible();
  await expect(page.locator('.tt-delta')).toHaveClass(/is-down/);
  // "Why it works": engine-checked sentences appear under the solution.
  await expect(page.locator('.tt-why p').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.tt-why')).not.toContainText('Checking with the engine', { timeout: 60_000 });
  await expect(page.locator('.tt-why')).toContainText(/next best move|checkmate|only legal move/);
  await page.screenshot({ path: join(shots, '41b-tactics-why.png') });
  await page.waitForTimeout(1000);

  // Read the puzzle back from IndexedDB.
  const puzzle = await page.evaluate(
    () =>
      new Promise<{ fen: string; moves: string[] }>((res, rej) => {
        // Runs in the renderer; typed structurally because tests compile without DOM types.
        interface Req<T> {
          result: T;
          error: unknown;
          onsuccess: (() => void) | null;
          onerror: (() => void) | null;
        }
        interface Db {
          transaction(s: string, m: string): { objectStore(s: string): { getAll(): Req<{ puzzle: { fen: string; moves: string[] } }[]> } };
        }
        const idb = (globalThis as unknown as { indexedDB: { open(n: string): Req<Db> } }).indexedDB;
        const req = idb.open('margin');
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction('puzzleAttempts', 'readonly').objectStore('puzzleAttempts').getAll();
          all.onsuccess = () => res(all.result[all.result.length - 1]!.puzzle);
        };
      }),
  );
  const orientation = puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white';

  // Retry, first with a wrong move: it is taken back and the board accepts another try.
  await page.getByRole('button', { name: /Retry/ }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 10_000 });
  const wrong = await wrongMove(puzzle);
  await click(page, wrong.slice(0, 2), orientation);
  await click(page, wrong.slice(2, 4), orientation);
  await expect(page.locator('.tt-msg')).toContainText('Try again');
  await page.waitForTimeout(900);
  // Then solve it move by move.
  for (let s = 1; s < puzzle.moves.length; s += 2) {
    if (s > 1) await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 10_000 });
    const m = puzzle.moves[s]!;
    await click(page, m.slice(0, 2), orientation);
    await click(page, m.slice(2, 4), orientation);
    await page.waitForTimeout(150);
  }
  await expect(page.locator('.tt-msg')).toContainText('Finished, but not cleanly', { timeout: 10_000 });
  await page.screenshot({ path: join(shots, '42-tactics-done.png') });

  await page.getByRole('tab', { name: 'Progress' }).click();
  await expect(page.locator('.figure-value').first()).not.toHaveText('–');
  await expect(page.locator('.figure').filter({ hasText: 'Due for review' }).locator('.figure-value')).toHaveText('1');
  await page.screenshot({ path: join(shots, '43-tactics-progress.png') });
  await app.close();
});

test('tactics: puzzles from my own reviewed games', async () => {
  const { readFileSync } = await import('node:fs');
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Fast/ }).click();
  const user = page.locator('.set-row').filter({ hasText: 'chess.com username' }).locator('input');
  await user.fill('EirikGu66');
  await user.blur();
  await page.getByRole('link', { name: 'Library' }).click();
  const fx = JSON.parse(readFileSync(join(root, '../../packages/core/fixtures/chesscom-game.json'), 'utf8'));
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(fx.pgn);
  await page.getByRole('button', { name: 'Add to library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('.figure-value').first()).toBeVisible({ timeout: 120_000 });
  // Puzzles come from finished reviews: wait for the last passes (threat check, explanations) too.
  await expect(page.locator('p.mp-status')).toHaveCount(0, { timeout: 120_000 });
  await page.getByRole('link', { name: 'Tactics' }).click();
  await page.getByRole('button', { name: /From my games/ }).click();
  await expect(page.getByRole('button', { name: /From my games \([1-9]/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /^Start/ }).click();
  // The puzzle is extended with the engine before it starts, which can take a while on a busy machine.
  await expect(page.locator('.tt-msg')).toContainText(/find the best move for White/i, { timeout: 60_000 });
  await page.getByRole('button', { name: /Show solution/ }).click();
  await expect(page.locator('.tt-info')).toContainText('From your game, where you played');
  await expect(page.locator('.tt-why')).not.toContainText('Checking with the engine', { timeout: 60_000 });
  await page.screenshot({ path: join(shots, '44-tactics-own.png') });
  await app.close();
});

/** A legal move for the solver that isn't the solution's first move. */
async function wrongMove(p: { fen: string; moves: string[] }): Promise<string> {
  // chessops is an ES module; specs are compiled to CommonJS, so it's imported at run time.
  const [{ Chess }, { parseFen }, { makeUci, parseUci }] = await Promise.all([import('chessops/chess'), import('chessops/fen'), import('chessops/util')]);
  const pos = Chess.fromSetup(parseFen(p.fen).unwrap()).unwrap();
  pos.play(parseUci(p.moves[0]!)!);
  for (const [from, dests] of pos.allDests()) {
    for (const to of dests) {
      const uci = makeUci({ from, to });
      if (uci !== p.moves[1]!.slice(0, 4)) return uci;
    }
  }
  throw new Error('no alternative move');
}
