import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';

/**
 * Sign in on two copies of the app and see a game follow. Needs a build that
 * points at the local Supabase (`npx electron-vite build --mode development`
 * with `supabase start` running); skipped otherwise.
 */
const root = resolve(__dirname, '../..');
const shots = join(root, 'test-results', 'screens');
const html = (() => {
  try {
    return readFileSync(join(root, 'out/renderer/index.html'), 'utf8');
  } catch {
    return '';
  }
})();
const MAIL = 'http://127.0.0.1:54424';
const configured = /connect-src 'self' http:\/\/127\.0\.0\.1:\d+/.test(html);

async function launch() {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, MARGIN_USER_DATA: mkdtempSync(join(tmpdir(), 'margin-sync-')) } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible({ timeout: 20_000 });
  return { app, page };
}

async function latestCode(email: string, after: number): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const list = (await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages: { ID: string; Created: string }[] };
    const msg = list.messages?.find((m) => Date.parse(m.Created) >= after - 1000);
    if (msg) {
      const body = (await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
      const code = body.Text.match(/\b\d{6}\b/)?.[0];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('no code arrived');
}

async function signIn(page: Page, email: string) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  const sent = Date.now();
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Sign-in code').fill(await latestCode(email, sent));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(email)).toBeVisible({ timeout: 15_000 });
}

test.skip(!configured, 'build with --mode development against a local Supabase to run');

test('a game imported on one device appears on another', async () => {
  const email = `e2e-${Date.now()}@margin.test`;
  const one = await launch();
  await signIn(one.page, email);
  await expect(one.page.locator('.set-hint', { hasText: 'Synced just now' })).toBeVisible({ timeout: 15_000 });
  await one.page.screenshot({ path: join(shots, 'sync-1-account.png') });

  const fixture = JSON.parse(readFileSync(join(root, '../../packages/core/fixtures/chesscom-game.json'), 'utf8'));
  await one.page.getByRole('link', { name: 'Library' }).click();
  await one.page.getByRole('button', { name: 'Paste PGN' }).click();
  await one.page.locator('textarea').fill(fixture.pgn);
  await one.page.getByRole('button', { name: 'Add to library' }).click();
  await expect(one.page.locator('.game-scroll .game-row')).toHaveCount(1);
  await one.page.getByRole('link', { name: 'Settings' }).click();
  await one.page.getByRole('button', { name: 'Sync now' }).click();
  await expect(one.page.locator('.set-hint', { hasText: 'Synced just now' })).toBeVisible({ timeout: 15_000 });
  await expect(one.page.locator('.topbar-status')).toContainText('Synced');

  const two = await launch();
  await signIn(two.page, email);
  await two.page.getByRole('link', { name: 'Library' }).click();
  await expect(two.page.locator('.game-scroll .game-row')).toHaveCount(1, { timeout: 15_000 });
  await expect(two.page.locator('.game-scroll .game-row')).toContainText('MagnusCarlsen');
  await two.page.screenshot({ path: join(shots, 'sync-2-other-device.png') });

  // Signing out keeps the local library.
  await two.page.getByRole('link', { name: 'Settings' }).click();
  await two.page.getByRole('button', { name: 'Sign out' }).click();
  await expect(two.page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await two.page.screenshot({ path: join(shots, 'sync-3-signed-out.png') });
  await two.page.getByRole('link', { name: 'Library' }).click();
  await expect(two.page.locator('.game-scroll .game-row')).toHaveCount(1);

  await one.app.close();
  await two.app.close();
});
