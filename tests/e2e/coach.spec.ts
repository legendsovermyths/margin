import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const root = resolve(__dirname, '../..');
const shots = join(root, 'test-results', 'screens');

// Live: needs VERTEX_AI_SERVICE_ACCOUNT (the app reads it as an environment credential).
test.skip(!process.env.VERTEX_AI_SERVICE_ACCOUNT, 'needs VERTEX_AI_SERVICE_ACCOUNT');

test('coach: story on the report and comments on key moments', async () => {
  test.setTimeout(600_000);
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'm-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: /Fast/ }).click();
  await page.locator('.set-row').filter({ hasText: 'Reword with a model' }).getByRole('radio', { name: 'On' }).click();
  await page.locator('.set-row').filter({ hasText: /^Coach/ }).getByRole('radio', { name: 'Dry wit' }).click();
  const user = page.locator('.set-row').filter({ hasText: 'chess.com username' }).locator('input');
  await user.fill('anibitte');
  await user.blur();
  await page.getByRole('link', { name: 'Library' }).click();
  const fx = JSON.parse(readFileSync(join(root, 'tests/fixtures/chesscom-lowrated-3.json'), 'utf8'));
  await page.getByRole('button', { name: 'Paste PGN' }).click();
  await page.locator('textarea').fill(fx.pgn);
  await page.getByRole('button', { name: 'Add to library' }).click();
  await page.locator('.game-scroll .game-row').first().click();
  await expect(page.locator('.coach-story-text')).toBeVisible({ timeout: 400_000 });
  await expect(page.locator('.coach-story-note')).toContainText(/Dry wit|Summary from the engine facts/);
  await page.locator('.coach-story').scrollIntoViewIfNeeded();
  await page.locator('.report').screenshot({ path: join(shots, '50-coach-story.png') });
  await page.getByRole('tab', { name: /moments/i }).click();
  await page.locator('.moment').nth(1).click();
  await page.waitForTimeout(600);
  await page.locator('.moments').screenshot({ path: join(shots, '51-coach-moments.png') });
  await page.locator('.move-panel').scrollIntoViewIfNeeded();
  await page.locator('.move-panel').screenshot({ path: join(shots, '52-coach-move-panel.png') });
  await app.close();
});
