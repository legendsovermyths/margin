import 'fake-indexeddb/auto';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildGame, parsePgnGames } from '@margin/core/chess/pgn';
import { replayRating, type SyncedSettingKey } from '@margin/core/sync/records';
import { MarginDB } from '../../src/renderer/db/schema';
import { SyncEngine, noteSettingsChange, type SettingsIO } from '@margin/app/sync/engine';
import { dexieSyncStore } from '../../src/renderer/sync/store';
import { installTracking } from '../../src/renderer/sync/tracking';
import { SqlStore } from '@margin/app/db/sqlStore';
import { nodeSqlDb } from '@margin/app/db/nodeSql';

/**
 * Two devices of one user, and a second user, against a local Supabase
 * (`supabase start`). Skipped when it is not running.
 */
function localSupabase(): Record<string, string> | undefined {
  try {
    const out = execSync('supabase status -o env', { cwd: resolve(__dirname, '../../../..'), stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 }).toString();
    const env = Object.fromEntries(out.split('\n').map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m![1]!, m![2]!]));
    return env.API_URL && env.ANON_KEY && env.SERVICE_ROLE_KEY ? env : undefined;
  } catch {
    return undefined;
  }
}

const env = localSupabase();
const settle = () => new Promise((r) => setTimeout(r, 60));
/** Node 20 has no WebSocket; Margin never uses realtime, so a stub keeps the client happy. */
const realtime = { transport: class {} as never };

function memorySettings(initial: Partial<Record<SyncedSettingKey, unknown>> = {}): SettingsIO & { values: Partial<Record<SyncedSettingKey, unknown>> } {
  const values = { ...initial };
  return {
    values,
    read: async () => ({ ...values }),
    apply: async (v) => void Object.assign(values, v),
  };
}

describe.runIf(!!env)('cloud sync against a local Supabase', () => {
  const stamp = Date.now();
  const emailA = `a-${stamp}@margin.test`;
  const emailB = `b-${stamp}@margin.test`;
  const password = `pw-${stamp}-Margin!`;
  let admin: SupabaseClient;
  let uidA = '';
  let uidB = '';

  const client = () => createClient(env!.API_URL!, env!.ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false }, realtime });
  const signedIn = async (email: string) => {
    const sb = client();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { sb, uid: data.user!.id };
  };
  const device = (name: string) => {
    const db = new MarginDB(`${name}-${stamp}`);
    installTracking(db);
    return db;
  };

  beforeAll(async () => {
    admin = createClient(env!.API_URL!, env!.SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false }, realtime });
    for (const email of [emailA, emailB]) {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      if (email === emailA) uidA = data.user.id;
      else uidB = data.user.id;
    }
  });
  afterAll(async () => {
    for (const id of [uidA, uidB]) if (id) await admin.auth.admin.deleteUser(id).catch(() => undefined);
  });

  it('keeps two devices of one user in step', async () => {
    const d1 = device('one');
    const d2 = device('two');
    const io1 = memorySettings({ theme: 'study', pieceSet: 'margin' });
    const io2 = memorySettings({ theme: 'paper', pieceSet: 'cburnett' });
    const a1 = await signedIn(emailA);
    const a2 = await signedIn(emailA);
    const e1 = new SyncEngine(dexieSyncStore(d1), a1.sb, a1.uid, io1);
    const e2 = new SyncEngine(dexieSyncStore(d2), a2.sb, a2.uid, io2);

    // Device one: a reviewed game, a study, two puzzles and a missed-puzzle schedule.
    const fixture = JSON.parse(readFileSync(resolve(__dirname, '../../../../packages/core/fixtures/chesscom-game.json'), 'utf8'));
    const { game, plies } = buildGame(parsePgnGames(fixture.pgn)[0]!, { source: 'pgn', pgn: fixture.pgn });
    await d1.games.add(game);
    await d1.plies.bulkPut(plies);
    const longPv = Array.from({ length: 20 }, () => 'e2e4');
    await d1.annotations.bulkPut([
      { gameId: game.id, passId: 'engine', passVersion: 1, stamp: 'v1', createdAt: 1, data: { evals: [{ lines: [1, 2, 3, 4].map((rank) => ({ rank, cpWhite: 30, pvUci: longPv })) }] } },
      { gameId: game.id, passId: 'classify', passVersion: 4, stamp: 'v4', createdAt: 1, data: { moves: ['best'] } },
    ]);
    await d1.gameSummary.put({ gameId: game.id, playedAt: game.playedAt } as never);
    await d1.games.update(game.id, { analysedAt: 1000, analysedWith: 'balanced' });
    await d1.studies.add({ id: 'st1', name: 'Najdorf', createdAt: 1, updatedAt: 100, chapters: [] });
    const puzzle = (id: string, rating: number) => ({ id, fen: '8/8/8/8/8/8/8/8 w - - 0 1', moves: [], rating, rd: 80, popularity: 0, plays: 0, themes: [] });
    for (const [i, solved] of [[1, true], [2, false]] as const) {
      await d1.puzzleAttempts.add({ puzzleId: `p${i}`, at: 1000 + i, puzzleRating: 1500, themes: [], solved, assisted: false, timeMs: 1, rated: true, puzzle: puzzle(`p${i}`, 1500), source: 'bank' });
    }
    await d1.puzzleReview.put({ puzzleId: 'p2', step: 0, dueAt: 5 });
    await d1.studyReview.put({ id: 'st1|c|recall|k', studyId: 'st1', chapterId: 'c', kind: 'recall', fenKey: 'k', step: 0, dueAt: 7 });
    await noteSettingsChange(dexieSyncStore(d1), ['pieceSet'], 2000);
    await settle();

    await e1.seed();
    await e1.sync();
    expect(await d1.outbox.count()).toBe(0);

    // Device two signs in for the first time and receives all of it.
    await e2.seed();
    await e2.sync();
    const g2 = await d2.games.get(game.id);
    expect(g2?.pgn).toBe(game.pgn);
    expect(g2?.analysedAt).toBe(1000);
    expect(await d2.plies.where('gameId').equals(game.id).count()).toBe(plies.length);
    const engine = (await d2.annotations.get([game.id, 'engine']))!.data as { evals: { lines: { pvUci: string[] }[] }[] };
    expect(engine.evals[0]!.lines).toHaveLength(3);
    expect(engine.evals[0]!.lines[0]!.pvUci).toHaveLength(10);
    expect((await d2.annotations.get([game.id, 'classify']))?.stamp).toBe('v4');
    expect(await d2.gameSummary.get(game.id)).toBeTruthy();
    expect((await d2.studies.get('st1'))?.name).toBe('Najdorf');
    expect(await d2.puzzleAttempts.count()).toBe(2);
    expect((await d2.puzzleReview.get('p2'))?.dueAt).toBe(5);
    expect((await d2.studyReview.get('st1|c|recall|k'))?.dueAt).toBe(7);
    // The setting changed on device one wins; device two's untouched default does not overwrite it.
    expect(io2.values.pieceSet).toBe('margin');
    await e1.sync();
    expect(io1.values.pieceSet).toBe('margin');

    // Both solve puzzles offline, then sync: same attempts and the same rating everywhere.
    await d1.puzzleAttempts.add({ puzzleId: 'p3', at: 3000, puzzleRating: 1700, themes: [], solved: true, assisted: false, timeMs: 1, rated: true, puzzle: puzzle('p3', 1700), source: 'bank' });
    await d2.puzzleAttempts.add({ puzzleId: 'p4', at: 3001, puzzleRating: 1300, themes: [], solved: false, assisted: false, timeMs: 1, rated: true, puzzle: puzzle('p4', 1300), source: 'bank' });
    await settle();
    await e1.sync();
    await e2.sync();
    await e1.sync();
    expect(await d1.puzzleAttempts.count()).toBe(4);
    expect(await d2.puzzleAttempts.count()).toBe(4);
    const r1 = (await d1.meta.get('tactics.rating'))?.value;
    expect(r1).toEqual((await d2.meta.get('tactics.rating'))?.value);
    expect(r1).toEqual(replayRating(await d1.puzzleAttempts.toArray()));

    // The later edit of a study wins on both devices.
    await d1.studies.update('st1', { name: 'Najdorf, old', updatedAt: 200 });
    await d2.studies.update('st1', { name: 'Najdorf, English Attack', updatedAt: 300 });
    await settle();
    await e1.sync();
    await e2.sync();
    await e1.sync();
    expect((await d1.studies.get('st1'))?.name).toBe('Najdorf, English Attack');
    expect((await d2.studies.get('st1'))?.name).toBe('Najdorf, English Attack');

    // A game deleted on one device disappears from the other, and stays deleted.
    await d2.games.delete(game.id);
    await settle();
    await e2.sync();
    await e1.sync();
    expect(await d1.games.get(game.id)).toBeUndefined();
    expect(await d1.plies.where('gameId').equals(game.id).count()).toBe(0);
    await e1.seed();
    await e1.sync();
    await e2.sync();
    expect(await d2.games.get(game.id)).toBeUndefined();
  }, 60_000);

  it('keeps a phone and a desktop in step', async () => {
    const email = `phone-${stamp}@margin.test`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (createError) throw createError;
    try {
      const desk = device('desk');
      const phone = await SqlStore.open(nodeSqlDb());
      const ioDesk = memorySettings({ theme: 'study', boardTheme: 'green' });
      const ioPhone = memorySettings({ theme: 'study', boardTheme: 'brown' });
      const a = await signedIn(email);
      const b = await signedIn(email);
      const eDesk = new SyncEngine(dexieSyncStore(desk), a.sb, a.uid, ioDesk);
      const ePhone = new SyncEngine(phone, b.sb, b.uid, ioPhone);

      // The phone imports and reviews a game, solves two puzzles and schedules a miss.
      const fx = JSON.parse(readFileSync(resolve(__dirname, '../../../../packages/core/fixtures/chesscom-lowrated-5.json'), 'utf8'));
      const { game, plies } = buildGame(parsePgnGames(fx.pgn)[0]!, { source: 'chesscom', pgn: fx.pgn });
      expect(await phone.saveGames([{ game, plies }])).toBe(1);
      const longPv = Array.from({ length: 20 }, () => 'd2d4');
      await phone.annotationStore.save(game.id, 'engine', 1, 'e1', { evals: [{ lines: [1, 2, 3, 4, 5].map((rank) => ({ rank, cpWhite: 12, pvUci: longPv })) }] });
      await phone.annotationStore.save(game.id, 'classify', 4, 'c4', { moves: ['book', 'blunder'] });
      await phone.markAnalysed(game.id, { gameId: game.id, playedAt: game.playedAt } as never, 'balanced');
      const puzzle = (id: string) => ({ id, fen: '8/8/8/8/8/8/8/8 w - - 0 1', moves: [], rating: 1500, rd: 80, popularity: 0, plays: 0, themes: [] });
      await phone.addAttempt({ puzzleId: 'q1', at: 10, puzzleRating: 1500, themes: [], solved: true, assisted: false, timeMs: 1, rated: true, puzzle: puzzle('q1'), source: 'bank' });
      await phone.addAttempt({ puzzleId: 'q2', at: 11, puzzleRating: 1600, themes: [], solved: false, assisted: false, timeMs: 1, rated: true, puzzle: puzzle('q2'), source: 'bank' });
      await phone.putPuzzleReview({ puzzleId: 'q2', step: 0, dueAt: 50 });
      // The desktop has a study and a puzzle of its own.
      await desk.studies.add({ id: 'st-desk', name: 'Caro-Kann', createdAt: 1, updatedAt: 100, chapters: [] });
      await desk.puzzleAttempts.add({ puzzleId: 'q3', at: 12, puzzleRating: 1400, themes: [], solved: true, assisted: false, timeMs: 1, rated: true, puzzle: puzzle('q3'), source: 'bank' });
      await settle();

      await ePhone.seed();
      await ePhone.sync();
      expect(await phone.outboxCount()).toBe(0);
      await eDesk.seed();
      await eDesk.sync();
      await ePhone.sync();

      // The desktop has the phone's reviewed game, with evaluations trimmed for the cloud.
      const g = await desk.games.get(game.id);
      expect(g?.analysedWith).toBe('balanced');
      expect(await desk.plies.where('gameId').equals(game.id).count()).toBe(plies.length);
      const ev = (await desk.annotations.get([game.id, 'engine']))!.data as { evals: { lines: { pvUci: string[] }[] }[] };
      expect(ev.evals[0]!.lines).toHaveLength(3);
      expect(ev.evals[0]!.lines[0]!.pvUci).toHaveLength(10);
      expect((await desk.annotations.get([game.id, 'classify']))?.data).toEqual({ moves: ['book', 'blunder'] });
      expect((await desk.puzzleReview.get('q2'))?.dueAt).toBe(50);
      // The phone has the desktop's study; both have all three attempts and the same rating.
      expect((await phone.getStudy('st-desk'))?.name).toBe('Caro-Kann');
      expect((await phone.allAttempts()).map((x) => x.puzzleId).sort()).toEqual(['q1', 'q2', 'q3']);
      expect(await desk.puzzleAttempts.count()).toBe(3);
      expect(await phone.getMeta('tactics.rating')).toEqual((await desk.meta.get('tactics.rating'))?.value);

      // Deletions travel both ways.
      await desk.games.delete(game.id);
      await phone.deleteStudy('st-desk');
      await settle();
      await eDesk.sync();
      await ePhone.sync();
      await eDesk.sync();
      expect(await phone.getGame(game.id)).toBeUndefined();
      expect(await phone.plies(game.id)).toEqual([]);
      expect(await desk.studies.get('st-desk')).toBeUndefined();
    } finally {
      await admin.auth.admin.deleteUser(created.user.id);
    }
  }, 60_000);

  it('never shows one user another user’s data', async () => {
    const b = await signedIn(emailB);
    for (const table of ['games', 'studies', 'puzzle_attempts', 'settings', 'game_reviews']) {
      const { data, error } = await b.sb.from(table).select('id');
      expect(error).toBeNull();
      expect(data, table).toEqual([]);
    }
    // Writing into someone else's rows is refused.
    const { error } = await b.sb.from('studies').upsert({ user_id: uidA, id: 'st1', data: { name: 'mine now' }, client_updated_at: Date.now() }, { onConflict: 'user_id,id' });
    expect(error).not.toBeNull();
    const a = await signedIn(emailA);
    expect((await a.sb.from('studies').select('data').eq('id', 'st1').single()).data?.data).toMatchObject({ name: 'Najdorf, English Attack' });
  });

  it('an older write never replaces a newer one', async () => {
    const a = await signedIn(emailA);
    await a.sb.from('studies').upsert({ user_id: a.uid, id: 'lww', data: { v: 'new' }, client_updated_at: 500 }, { onConflict: 'user_id,id' });
    await a.sb.from('studies').upsert({ user_id: a.uid, id: 'lww', data: { v: 'old' }, client_updated_at: 400 }, { onConflict: 'user_id,id' });
    expect((await a.sb.from('studies').select('data').eq('id', 'lww').single()).data?.data).toEqual({ v: 'new' });
  });

  it('deleting an account removes the user and all their rows', async () => {
    const b = await signedIn(emailB);
    await b.sb.from('studies').upsert({ user_id: b.uid, id: 'x', data: {}, client_updated_at: 1 }, { onConflict: 'user_id,id' });
    const { error } = await b.sb.rpc('delete_my_account');
    expect(error).toBeNull();
    expect((await admin.auth.admin.getUserById(uidB)).data.user).toBeNull();
    expect((await admin.from('studies').select('id').eq('user_id', uidB)).data).toEqual([]);
    uidB = '';
  });

  it('signs in with a 6-digit code sent by email', async () => {
    const email = `code-${stamp}@margin.test`;
    const sb = client();
    expect((await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })).error).toBeNull();
    const mail = env!.MAILPIT_URL ?? env!.INBUCKET_URL;
    let code: string | undefined;
    for (let i = 0; i < 40 && !code; i++) {
      const list = (await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages: { ID: string; Subject: string }[] };
      const msg = list.messages?.[0];
      if (msg) {
        expect(msg.Subject).toBe('Your Margin sign-in code');
        const body = (await (await fetch(`${mail}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
        code = body.Text.match(/\b\d{6}\b/)?.[0];
      } else await new Promise((r) => setTimeout(r, 250));
    }
    expect(code).toMatch(/^\d{6}$/);
    const { data, error } = await sb.auth.verifyOtp({ email, token: code!, type: 'email' });
    expect(error).toBeNull();
    expect(data.user?.email).toBe(email);
    await admin.auth.admin.deleteUser(data.user!.id);
  }, 30_000);
});
