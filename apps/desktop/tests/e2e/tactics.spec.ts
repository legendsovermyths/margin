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

async function launch() {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 920 });
  return { app, page };
}

/** The latest attempt, read back from IndexedDB, and how many there are. */
function lastAttempt(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ count: number; wrong?: string; daily?: { slot: string }; source: string; puzzle: { fen: string; moves: string[] } }>((res, rej) => {
        // Runs in the renderer; typed structurally because tests compile without DOM types.
        interface Req<T> {
          result: T;
          error: unknown;
          onsuccess: (() => void) | null;
          onerror: (() => void) | null;
        }
        type Row = { wrong?: string; daily?: { slot: string }; source: string; puzzle: { fen: string; moves: string[] } };
        interface Db {
          transaction(s: string, m: string): { objectStore(s: string): { getAll(): Req<Row[]> } };
        }
        const idb = (globalThis as unknown as { indexedDB: { open(n: string): Req<Db> } }).indexedDB;
        const req = idb.open('margin');
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction('puzzleAttempts', 'readonly').objectStore('puzzleAttempts').getAll();
          all.onsuccess = () => res({ count: all.result.length, ...all.result[all.result.length - 1]! });
        };
      }),
  );
}

test('tactics: today’s training from start to recap', async () => {
  test.setTimeout(300_000);
  const { app, page } = await launch();
  await page.getByRole('link', { name: 'Tactics' }).click();
  await expect(page.locator('.tt-today-title')).toHaveText('Today’s training');
  await expect(page.locator('.tt-lines')).toContainText('This week’s focus');
  await expect(page.locator('.tt-week')).toContainText('0 of 4 days this week');

  await expect(page.locator('.tt-today')).toContainText(/\d+ puzzles, about \d+ minutes/, { timeout: 20_000 });
  await page.screenshot({ path: join(shots, '45-today.png') });
  await page.getByRole('button', { name: /Just \d minutes/ }).click();
  await expect(page.locator('.tt-slot')).toHaveText('Warm-up', { timeout: 20_000 });
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 10_000 });
  await page.screenshot({ path: join(shots, '46-today-solving.png') });
  // Help comes a step at a time.
  await page.keyboard.press('h');
  await expect(page.getByRole('button', { name: /More help/ })).toBeVisible();

  // Leave and come back, even after a restart: the same puzzle is still there, with its help used.
  const position = page.locator('.tt-position');
  await expect(position).toHaveText(/^1 of \d+$/);
  const board = () => page.locator('.tt-board cg-board piece').evaluateAll((els) => els.map((e) => `${e.className}@${(e as unknown as { style: { transform: string } }).style.transform}`).sort().join());
  await expect(page.locator('.tt-board cg-board piece.anim')).toHaveCount(0);
  const before = await board();
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('link', { name: 'Tactics' }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  await expect(position).toHaveText(/^1 of \d+$/);
  await expect.poll(board).toBe(before);
  await page.reload();
  await page.getByRole('link', { name: 'Tactics' }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  await expect.poll(board).toBe(before);
  expect((await lastAttempt(page)).count).toBe(1);
  await page.keyboard.press('s');
  await expect(page.locator('.tt-slot')).toContainText('this week’s focus');
  await page.screenshot({ path: join(shots, '46b-today-why.png') });
  await page.keyboard.press('n');
  await expect(position).toHaveText(/^2 of \d+$/, { timeout: 20_000 });

  // The rest, by looking at the solutions.
  for (let i = 0; i < 14; i++) {
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
    await page.keyboard.press('s');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'revealed');
    await expect.poll(async () => (await lastAttempt(page)).count).toBe(i + 2);
    await page.keyboard.press('n');
    await expect(page.locator('.tt-today, .tt-status[data-status="solving"]').first()).toBeVisible({ timeout: 20_000 });
    if (await page.locator('.tt-today').isVisible()) break;
  }
  await expect(page.locator('.tt-today-title')).toHaveText('Done for today');
  await expect(page.locator('.tt-today')).toContainText('solved cleanly in');
  await expect(page.locator('.tt-week')).toContainText('1 of 4 days this week');
  await expect(page.getByRole('button', { name: 'Keep going' })).toBeVisible();
  await page.screenshot({ path: join(shots, '47-today-done.png') });
  await app.close();
});

test('tactics: rated miss, retry and solve, progress and review queue', async () => {
  const { app, page } = await launch();
  await page.getByRole('link', { name: 'Tactics' }).click();
  await page.getByRole('tab', { name: 'Practice' }).click();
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

  const { puzzle } = await lastAttempt(page);
  const orientation = puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white';

  // Retry, first with a wrong move: it is taken back and the board accepts another try.
  await page.getByRole('button', { name: /Retry/ }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 10_000 });
  const wrong = await wrongMove(puzzle);
  await click(page, wrong.slice(0, 2), orientation);
  await click(page, wrong.slice(2, 4), orientation);
  await expect(page.locator('.tt-msg')).toContainText('Try again');
  // The engine answers it on the board and says what is wrong with it.
  await expect(page.locator('.tt-refutation')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: join(shots, '41c-tactics-refuted.png') });
  await page.waitForTimeout(1500);
  // Then solve it move by move.
  for (let s = 1; s < puzzle.moves.length; s += 2) {
    if (s > 1) await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 10_000 });
    const m = puzzle.moves[s]!;
    await click(page, m.slice(0, 2), orientation);
    await click(page, m.slice(2, 4), orientation);
    await page.waitForTimeout(150);
  }
  await expect(page.locator('.tt-msg')).toContainText('Solved, not cleanly', { timeout: 10_000 });
  await page.screenshot({ path: join(shots, '42-tactics-done.png') });

  await page.getByRole('tab', { name: 'Progress' }).click();
  await expect(page.locator('.figure-value').first()).not.toHaveText('–');
  await expect(page.locator('.figure').filter({ hasText: 'Due for review' }).locator('.figure-value')).toHaveText('0'); // Scheduled for tomorrow.
  await page.screenshot({ path: join(shots, '43-tactics-progress.png') });
  await app.close();
});

test('tactics: puzzles from my own reviewed games', async () => {
  const { readFileSync } = await import('node:fs');
  const { app, page } = await launch();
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
  await expect(page.locator('.tt-lines')).toContainText(/position(s)? from your own games/, { timeout: 15_000 });
  // Today's session opens with an easy one, then your own game.
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('.tt-slot')).toHaveText('Warm-up', { timeout: 20_000 });
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  await page.keyboard.press('s');
  await expect.poll(async () => (await lastAttempt(page)).count).toBe(1);
  await page.keyboard.press('n');
  await expect(page.locator('.tt-slot')).toHaveText(/^Your game against MagnusCarlsen, \d+ (months|years) ago$/, { timeout: 60_000 });
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  await page.screenshot({ path: join(shots, '48-today-own.png') });

  await page.getByRole('tab', { name: 'Practice' }).click();
  await page.getByRole('radio', { name: /My mistakes/ }).click();
  await page.getByRole('button', { name: /^Start/ }).click();
  // The puzzle is extended with the engine before it starts, which can take a while on a busy machine.
  await expect(page.locator('.tt-msg')).toContainText(/find the best move for White/i, { timeout: 60_000 });
  await page.getByRole('button', { name: /Show solution/ }).click();
  await expect(page.locator('.tt-info')).toContainText(/From your game against MagnusCarlsen, where you played/);
  await expect(page.locator('.tt-why')).not.toContainText('Checking with the engine', { timeout: 60_000 });
  await page.screenshot({ path: join(shots, '44-tactics-own.png') });

  // Puzzles from the set still come after one of your own.
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('radio', { name: /Pick a level/ }).click();
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });

  // The reviewed game shows up in the blind spots, and a row leads to practising it.
  await page.getByRole('tab', { name: 'Progress' }).click();
  await expect(page.locator('.tt-spots')).toBeVisible();
  await page.screenshot({ path: join(shots, '49-blind-spots.png') });
  await page.locator('.tt-spot').getByRole('button', { name: 'Practise' }).first().click();
  await expect(page.getByRole('radio', { name: /Pick a level/ })).toBeChecked();
  await expect(page.locator('.tt-setup .chip.is-on').filter({ hasText: '×' })).toHaveCount(1);

  // "Your move" gives nothing away.
  let judged = false;
  await page.getByRole('radio', { name: /Your move/ }).click();
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('n');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 30_000 });
    await expect(page.locator('.tt-msg')).toHaveText('Is there a tactic? Play your move');
    if (i === 0) await page.screenshot({ path: join(shots, '50-your-move.png') });
    await page.keyboard.press('h');
    const quiet = (await page.locator('.tt-hint').textContent())!.startsWith('No tactic');
    await page.keyboard.press('s');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'revealed');
    if (!quiet) continue;
    await expect(page.locator('.tt-why')).toContainText('Nothing to win here');
    await page.screenshot({ path: join(shots, '51-quiet.png') });
    // Any other move is judged by the engine: sound, or it gives something away.
    const { puzzle } = await lastAttempt(page);
    const orientation = puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white';
    await page.waitForTimeout(800);
    await page.keyboard.press('r');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
    const other = await wrongMove(puzzle);
    await click(page, other.slice(0, 2), orientation);
    await click(page, other.slice(2, 4), orientation);
    await expect(page.locator('.tt-msg')).toHaveText(/^(Solved, not cleanly.*|That gives something away. Try again)$/, { timeout: 30_000 });
    judged = true;
    break;
  }
  await page.getByRole('button', { name: 'Change' }).click();
  expect(judged).toBe(true);
  await page.getByRole('radio', { name: /Defence/ }).click();
  await page.keyboard.press('n');
  await expect(page.locator('.tt-msg')).toHaveText(/Find the move that holds|You played .* What did it allow (White|Black)\?/, { timeout: 60_000 });
  await app.close();
});

test('tactics: a rush, a repeated set, and playing a puzzle out', async () => {
  const { app, page } = await launch();
  await page.getByRole('link', { name: 'Tactics' }).click();
  await page.getByRole('tab', { name: 'Practice' }).click();
  await page.screenshot({ path: join(shots, '52-practice.png') });

  // Miss three in a row.
  await page.getByRole('radio', { name: /Rush/ }).click();
  await page.getByRole('radio', { name: 'No clock' }).click();
  await page.screenshot({ path: join(shots, '53-rush-setup.png') });
  await page.keyboard.press('n');
  for (let miss = 1; miss <= 3; miss++) {
    await expect(page.locator('.tt-rush .tt-msg')).toHaveText(/Best move for/, { timeout: 20_000 });
    await page.waitForTimeout(900);
    if (miss === 1) await page.screenshot({ path: join(shots, '54-rush.png') });
    await missOnBoard(page);
    await expect(page.locator('.tt-rush-figures')).toContainText(`${miss}of 3 misses`, { timeout: 10_000 });
  }
  await expect(page.locator('.tt-rush')).toHaveAttribute('data-status', 'over', { timeout: 10_000 });
  await expect.poll(async () => (await lastAttempt(page)).count).toBe(3);
  await page.screenshot({ path: join(shots, '55-rush-over.png') });
  await page.getByRole('button', { name: 'Change' }).click();

  // A set remembers where it was.
  await page.getByRole('radio', { name: /Repeat a set/ }).click();
  await page.keyboard.press('n');
  await expect(page.locator('.tt-practice-head')).toContainText('round 1, 1 of 20', { timeout: 20_000 });
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  await page.keyboard.press('s');
  await expect.poll(async () => (await lastAttempt(page)).count).toBe(4);

  // Carry on from the end of a puzzle that isn't mate, against Stockfish.
  for (let i = 0; i < 15 && !(await page.getByRole('button', { name: 'Play it out' }).isVisible()); i++) {
    await page.keyboard.press('n');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
    await page.keyboard.press('s');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'revealed');
  }
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.locator('.tt-status')).toContainText(/Round 1: \d+ of 20 done/);
  await page.screenshot({ path: join(shots, '56-set.png') });
  await page.getByRole('button', { name: /Continue round 1/ }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('s');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'revealed');
    if (await page.getByRole('button', { name: 'Play it out' }).isVisible()) break;
    await page.keyboard.press('n');
    await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  }
  await page.getByRole('button', { name: 'Play it out' }).click();
  await expect(page.locator('.an-practice')).toContainText(/You play (White|Black) · Stockfish \d+/);
  await page.screenshot({ path: join(shots, '57-play-out.png') });
  await app.close();
});

/** Play a move on the board that isn't the answer. No pawns, so no promotion to choose. */
async function missOnBoard(page: Page) {
  // Only the misses: the move may turn out to be right, and then "solved" goes up instead.
  const misses = async () => /(\d+)of 3 misses/.exec((await page.locator('.tt-rush-figures').textContent()) ?? '')?.[1];
  const before = await misses();
  const pieces = page.locator('.tt-board cg-board piece:not(.pawn)');
  const dests = page.locator('.tt-board cg-board square.move-dest');
  await expect(async () => {
    for (let i = 0; i < (await pieces.count()); i++) {
      // The board is redrawn between puzzles, so anything on it can be gone by the time it is clicked.
      const box = await pieces.nth(i).boundingBox({ timeout: 500 }).catch(() => null);
      if (!box) continue;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(50);
      const to = (await dests.count()) ? await dests.last().boundingBox({ timeout: 500 }).catch(() => null) : null;
      if (!to) continue;
      await page.mouse.click(to.x + to.width / 2, to.y + to.height / 2);
      await page.waitForTimeout(150);
      if ((await misses()) !== before) return;
      // It was right: wait for the reply or the next puzzle.
      await page.waitForTimeout(1200);
    }
    expect(await misses()).not.toBe(before);
  }).toPass({ timeout: 60_000 });
}

test('tactics: explanations don’t wait for a game being reviewed', async () => {
  const { readFileSync } = await import('node:fs');
  const { app, page } = await launch();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Deep/ }).click();
  await page.getByRole('link', { name: 'Library' }).click();
  const fx = JSON.parse(readFileSync(join(root, '../../packages/core/fixtures/chesscom-game.json'), 'utf8'));
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(fx.pgn);
  await page.getByRole('button', { name: 'Add to library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('p.mp-status')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('link', { name: 'Tactics' }).click();
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('.tt-status')).toHaveAttribute('data-status', 'solving', { timeout: 20_000 });
  await page.keyboard.press('s');
  await expect(page.locator('.tt-why')).toContainText(/next best move|checkmate|only legal move/, { timeout: 30_000 });
  await expect(page.locator('.tt-why')).not.toContainText('Checking with the engine', { timeout: 30_000 });
  // The review is still going.
  await page.getByRole('link', { name: 'Library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('p.mp-status')).toBeVisible();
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
