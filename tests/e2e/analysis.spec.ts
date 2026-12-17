import { mkdtempSync } from 'node:fs';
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
  await page.waitForFunction(() => document.querySelectorAll('.tm').length >= 2, null, { timeout: 15_000 });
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
