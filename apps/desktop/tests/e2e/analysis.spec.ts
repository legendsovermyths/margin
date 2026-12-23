import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';
const root = resolve(__dirname, '../..');
const shots = join(root, 'test-results', 'screens');

async function sq(page: Page, key: string, flipped = false) {
  const box = (await page.locator('.an-board-wrap .board').boundingBox())!;
  const s = box.width / 8;
  let f = key.charCodeAt(0) - 97;
  let r = Number(key[1]) - 1;
  if (flipped) {
    f = 7 - f;
    r = 7 - r;
  }
  return { x: box.x + (f + 0.5) * s, y: box.y + (7 - r + 0.5) * s };
}
async function move(page: Page, from: string, to: string) {
  const a = await sq(page, from);
  const b = await sq(page, to);
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(120);
}

test('analysis board: moves, variations, engine, notes, studies, editor, practice, PGN', async () => {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } });
  const page = await app.firstWindow();
  page.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Analysis' }).click();
  await move(page, 'e2', 'e4');
  await move(page, 'e7', 'e5');
  await move(page, 'g1', 'f3');
  await move(page, 'b8', 'c6');
  await move(page, 'f1', 'b5');
  // Variation: back two moves and play Bc4 instead.
  await page.keyboard.press('ArrowLeft');
  await move(page, 'f1', 'c4');
  await expect(page.locator('.tree-var')).toContainText('Bc4');
  await expect(page.locator('.ap-line').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.review-meta')).toHaveText('C50 Italian Game');
  if (process.env.MARGIN_E2E_NETWORK) await expect(page.locator('.ex-row').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('.annot-input').fill('The Italian Game');
  await page.locator('.annot-input').blur();
  await page.getByRole('button', { name: '!?' }).click();
  await page.keyboard.press('x');
  await expect(page.locator('.ap-threat')).toContainText('d4', { timeout: 15_000 });
  await page.screenshot({ path: join(shots, '30-analysis.png') });

  // Save as study
  await page.getByRole('button', { name: /Save board as a new study/ }).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.chapter')).toHaveCount(1);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(shots, '31-study.png') });

  // Tablebase via editor
  await page.getByRole('button', { name: 'Set up position' }).click();
  await page.locator('.ed-fen').fill('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, '32-editor.png') });
  await page.getByRole('button', { name: 'Analyse this position' }).click();
  if (process.env.MARGIN_E2E_NETWORK) await expect(page.locator('.tb-move').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.player-line').first()).toHaveText('White to move');
  await page.screenshot({ path: join(shots, '33-tablebase.png') });

  // Practice against the engine from the start
  await page.getByRole('button', { name: 'New board' }).click();
  await page.locator('.an-select').selectOption('1500');
  await page.getByRole('button', { name: 'Play from here' }).click();
  await move(page, 'd2', 'd4');
  await expect.poll(() => page.locator('.tm').count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: join(shots, '34-practice.png') });
  await expect(page.locator('.an-practice')).toContainText('You play White');
  await page.getByRole('button', { name: 'Stop' }).click();

  // Load PGN with variations
  await page.getByRole('button', { name: 'Load FEN or PGN' }).click();
  await page.locator('.pgn-input').fill('1. e4 c5 (1... e5 2. Nf3 {King pawn} Nc6) 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 *');
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await page.keyboard.press('End');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(shots, '35-loaded.png') });
  await expect(page.locator('.review-meta')).toHaveText('B90 Sicilian Defense: Najdorf Variation');
  await expect(page.locator('.tree-var')).toContainText('King pawn');

  // Studies persist across reloads.
  await page.reload();
  await page.getByRole('link', { name: 'Analysis' }).click();
  await expect(page.locator('.study-name')).toHaveText('Study 1');
  await app.close();
});

test('analysis board: undo, previews, understanding a move, and nothing lost', async () => {
  const env = { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } as Record<string, string>;
  const start = async () => {
    const app = await electron.launch({ args: [root], cwd: root, env });
    const page = await app.firstWindow();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.getByRole('link', { name: 'Analysis' }).click();
    return { app, page };
  };
  let { app, page } = await start();
  const moves = page.locator('.tm');
  for (const [a, b] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5']] as const) await move(page, a, b);
  await expect(moves).toHaveCount(6);

  // Undo and redo, also across New board.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(moves).toHaveCount(4);
  await page.keyboard.press('Meta+z');
  await expect(moves).toHaveCount(6);
  await page.keyboard.press('Meta+Shift+z');
  await expect(moves).toHaveCount(4);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(moves).toHaveCount(0);
  await page.keyboard.press('Meta+z');
  await expect(moves).toHaveCount(6);
  await page.keyboard.press('End');

  // Pointing at an engine move shows it; leaving puts the board back. Clicking stays.
  const engineMove = page.locator('.ap-lines .lm-move').nth(2);
  await expect(engineMove).toBeVisible({ timeout: 15_000 });
  await engineMove.hover();
  await expect(page.locator('.pv-label')).toBeVisible();
  await page.mouse.move(5, 300);
  await expect(page.locator('.pv-label')).toHaveCount(0);
  await engineMove.click();
  await page.mouse.move(5, 300);
  await expect(page.locator('.pv-label')).toContainText('5.');
  await page.screenshot({ path: join(shots, '36-preview.png') });
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.pv-label')).toContainText('4…');
  await page.keyboard.press('Escape');
  await expect(page.locator('.pv-label')).toHaveCount(0);
  await expect(moves).toHaveCount(6);
  await engineMove.click();
  await page.getByRole('button', { name: 'Keep line' }).click();
  await expect(moves).toHaveCount(9);
  await page.keyboard.press('Meta+z');
  await expect(moves).toHaveCount(6);

  // Understand explains whatever move is on the board.
  await page.keyboard.press('w');
  await expect(page.locator('.un-move')).toHaveText('3… Bc5');
  await expect(page.locator('.un-grade')).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: join(shots, '37-understand.png') });
  await move(page, 'f3', 'g5');
  await expect(page.locator('.un-move')).toHaveText('4. Ng5');
  await expect(page.locator('.un-text')).toContainText('Qxg5', { timeout: 40_000 });
  await page.mouse.move(5, 300);
  await page.locator(':focus').blur({ timeout: 500 }).catch(() => undefined);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(shots, '38-why-not.png') });
  await page.locator('.ap-section', { hasText: 'The better line' }).locator('.lm-move').first().click();
  await expect(page.locator('.un-move')).not.toHaveText('4. Ng5');
  await expect(page.locator('.pv-label')).toContainText('4.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.un-move')).toHaveText('4. Ng5');
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('w');
  // Switching tabs with the pointer over a line leaves no preview behind.
  await expect(engineMove).toBeVisible({ timeout: 15_000 });
  await engineMove.hover();
  await expect(page.locator('.pv-label')).toBeVisible();
  await page.keyboard.press('w');
  await expect(page.locator('.pv-label')).toHaveCount(0);
  await page.keyboard.press('w');
  await page.waitForTimeout(600);
  await expect(page.locator('.pv-label')).toHaveCount(0);
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, '39-view-menu.png') });
  await page.keyboard.press('Escape');

  // The board is there again after a restart.
  await page.waitForTimeout(400);
  await app.close();
  ({ app, page } = await start());
  await expect(page.locator('.tm')).toHaveCount(6);
  await expect(page.locator('.tm.is-current')).toHaveText('Bc5');

  // An edit made right before opening another chapter is kept.
  await page.getByRole('button', { name: /Save board as a new study/ }).click();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Empty chapter' }).click();
  await expect(page.locator('.chapter')).toHaveCount(2);
  await page.locator('.chapter').first().click();
  await expect(page.locator('.tm')).toHaveCount(6);
  await page.keyboard.press('End');
  await page.locator('.annot-input').fill('Giuoco Piano');
  await page.locator('.chapter').nth(1).click();
  await expect(page.locator('.tm')).toHaveCount(0);
  await page.locator('.chapter').first().click();
  await page.keyboard.press('End');
  await expect(page.locator('.annot-input')).toHaveValue('Giuoco Piano');

  // The smallest window still fits.
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(shots, '40-small.png') });
  const over = await page.locator('.an-main').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  expect(await page.locator('.an-side').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 920 });

  // In practice, undo takes back your move and the reply to it.
  await page.getByRole('button', { name: 'New board' }).click();
  await page.getByRole('button', { name: 'Play from here' }).click();
  await expect(page.getByRole('tab', { name: 'Understand' })).toHaveCount(0);
  await move(page, 'd2', 'd4');
  await expect(page.locator('.tm')).toHaveCount(2, { timeout: 15_000 });
  await page.keyboard.press('Meta+z');
  await expect(page.locator('.tm')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.locator('.tm')).toHaveCount(0);
  await app.close();
});

test('analysis board: compare candidate moves', async () => {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } as Record<string, string> });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Analysis' }).click();
  for (const [a, b] of [['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5'], ['f3', 'g5']] as const) await move(page, a, b);
  await page.keyboard.press('w');

  // One click sets the move against the engine's choice.
  await page.getByRole('button', { name: 'Compare' }).click({ timeout: 60_000 });
  const rows = page.locator('.cmp-move');
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('.cmp-name')).toContainText('Ng5');
  await expect(page.locator('.cmp-verdict')).toContainText('is the strongest. Ng5 is much weaker.', { timeout: 60_000 });
  await expect(page.locator('.cmp .ap-meta')).toHaveText('1M positions each');

  // A move played at the position joins in, and the others are kept.
  await page.getByRole('button', { name: 'Add another move' }).click();
  await expect(page.getByText('Play a move on the board to add it')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, '41-compare-position.png') });
  await move(page, 'e1', 'g1');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('.cmp-verdict')).toContainText('about equal', { timeout: 60_000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(shots, '42-compare.png') });

  // Looking at a line leaves the comparison up; so does stepping through it.
  await rows.nth(1).locator('.cmp-name').click();
  await expect(rows.nth(1)).toHaveClass(/is-current/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(rows).toHaveCount(3);
  await page.keyboard.press('Escape');

  // Keep lines adds them all, as one step.
  const before = await page.locator('.tm').count();
  await page.getByRole('button', { name: 'Keep lines' }).click();
  await expect.poll(() => page.locator('.tm').count()).toBeGreaterThan(before + 8);
  await expect(rows).toHaveCount(3);
  await page.keyboard.press('Meta+z');
  await expect(page.locator('.tm')).toHaveCount(before);

  // Removing, moving away, coming back, and closing.
  await rows.first().hover();
  await page.getByRole('button', { name: 'Remove Ng5' }).click();
  await expect(rows).toHaveCount(2);
  await page.keyboard.press('Home');
  await expect(page.locator('.cmp')).toHaveCount(0);
  await page.keyboard.press('End');
  await expect(rows).toHaveCount(2);
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, '43-compare-small.png') });
  expect(await page.locator('.an-side').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.un-text')).toBeVisible();
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(page.locator('.cmp')).toHaveCount(0);
  await app.close();
});

test('analysis board: my own games from the position on the board', async () => {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } as Record<string, string> });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Settings' }).click();
  const username = page.getByLabel(/chess.com username/).or(page.locator('.set-row, .row', { hasText: 'chess.com username' }).locator('input')).first();
  await username.fill('anibitte');
  await username.blur();

  // With nothing imported it says what to do.
  await page.getByRole('link', { name: 'Analysis' }).click();
  const openings = page.locator('.ap-section', { hasText: 'Openings' });
  await openings.getByRole('button', { name: 'My games' }).click();
  await expect(openings).toContainText('Import your games');

  const games = JSON.parse(readFileSync(join(root, '../../packages/core/fixtures/chesscom-recent-12.json'), 'utf8')) as { pgn: string }[];
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(games.map((g) => g.pgn).join('\n\n'));
  await page.getByRole('button', { name: 'Add to library' }).click();
  await expect(page.locator('.game-row').nth(3)).toBeVisible();

  await page.getByRole('link', { name: 'Analysis' }).click();
  await expect(openings).toContainText('You played');
  await expect(openings).toContainText('Played against you');
  await openings.getByRole('button', { name: 'Filter' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, '44-my-games.png') });
  await openings.getByRole('button', { name: 'Daily', exact: true }).click();
  await expect(openings).toContainText('None of your daily games');
  await openings.getByRole('button', { name: 'All', exact: true }).click();

  // A move is played from the table; a game opens here, and undo brings the board back.
  await openings.locator('.ex-mine').first().click();
  await expect(page.locator('.tm')).toHaveCount(1);
  await openings.locator('.ex-mine-game').first().click();
  await expect.poll(() => page.locator('.tm').count()).toBeGreaterThan(10);
  await expect(page.locator('.tm.is-current')).toHaveCount(1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, '45-my-game-open.png') });
  await page.keyboard.press('Meta+z');
  await expect(page.locator('.tm')).toHaveCount(1);
  await app.close();
});
