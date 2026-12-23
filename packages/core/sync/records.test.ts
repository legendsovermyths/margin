import { describe, expect, it } from 'vitest';
import type { EngineEval } from '../types';
import { DEFAULT_RATING, ratePuzzle } from '../trainer/glicko2';
import { isSyncedSetting, packJson, remoteWins, replayRating, reviewFormat, reviewWins, trimEvals, unpackJson, type RatedAttempt } from './records';

const attempt = (at: number, solved: boolean, rating = 1500, rated = true, uid = String(at)): RatedAttempt => ({ uid, at, rated, solved, puzzle: { rating, rd: 80 } });

describe('rating replay', () => {
  it('equals the rating built one puzzle at a time', () => {
    const list = [attempt(1, true, 1400), attempt(2, false, 1650), attempt(3, true, 1500), attempt(4, true, 1720)];
    let incremental = DEFAULT_RATING;
    for (const a of list) incremental = ratePuzzle(incremental, a.puzzle, a.solved);
    expect(replayRating(list)).toEqual(incremental);
  });
  it('does not depend on the order attempts arrive in, and skips unrated ones', () => {
    const a = [attempt(3, true), attempt(1, false), attempt(2, true), attempt(5, true, 1500, false)];
    const b = [attempt(2, true), attempt(5, true, 1500, false), attempt(3, true), attempt(1, false)];
    expect(replayRating(a)).toEqual(replayRating(b));
    expect(replayRating([attempt(1, true, 1500, false)])).toEqual(DEFAULT_RATING);
  });
});

describe('conflict rules', () => {
  it('last write wins, ties keep the local copy', () => {
    expect(remoteWins(10, undefined)).toBe(true);
    expect(remoteWins(10, 9)).toBe(true);
    expect(remoteWins(10, 10)).toBe(false);
    expect(remoteWins(10, 11)).toBe(false);
  });
  it('a newer analysis wins, then a newer coach story', () => {
    expect(reviewWins({ format: 1, analysedAt: 5 }, {})).toBe(true);
    expect(reviewWins({ format: 1, analysedAt: 5 }, { analysedAt: 6 })).toBe(false);
    expect(reviewWins({ format: 1, analysedAt: 7 }, { analysedAt: 6 })).toBe(true);
    expect(reviewWins({ format: 1, analysedAt: 6, coachAt: 9 }, { analysedAt: 6, coachAt: 8 })).toBe(true);
    expect(reviewWins({ format: 1, analysedAt: 6 }, { analysedAt: 6 })).toBe(false);
    // A format this app does not know yet is left alone.
    expect(reviewWins({ format: 99, analysedAt: 9 }, {})).toBe(false);
  });
  it('a review from an older app never replaces a corrected one, however new', () => {
    expect(reviewWins({ format: 1, analysedAt: 9 }, { format: 2, analysedAt: 5 })).toBe(false);
    expect(reviewWins({ format: 2, analysedAt: 5 }, { format: 1, analysedAt: 9 })).toBe(true);
    expect(reviewFormat([{ passId: 'engine', passVersion: 1 }])).toBe(1);
    expect(reviewFormat([{ passId: 'engine', passVersion: 2 }])).toBe(2);
  });
});

describe('settings allow-list', () => {
  it('syncs preferences, never credentials or machine settings', () => {
    for (const k of ['theme', 'boardTheme', 'pieceSet', 'sound', 'coachPersona', 'ratingAware', 'chesscomUsername', 'tactics.config']) expect(isSyncedSetting(k), k).toBe(true);
    for (const k of ['enginePath', 'engineThreads', 'engineHashMb', 'llm', 'hasLichessToken', 'apiKey']) expect(isSyncedSetting(k), k).toBe(false);
  });
});

describe('review bundles', () => {
  it('trims evaluations to three lines of ten moves', () => {
    const pv = Array.from({ length: 30 }, () => 'e2e4');
    const ev = { lines: [1, 2, 3, 4, 5].map((rank) => ({ rank, cpWhite: 10, pvUci: pv })) } as EngineEval;
    const [t] = trimEvals([ev]);
    expect(t!.lines).toHaveLength(3);
    expect(t!.lines.every((l) => l.pvUci.length === 10)).toBe(true);
    expect(ev.lines).toHaveLength(5);
  });
  it('round-trips through gzip and base64', async () => {
    const value = { a: 'x'.repeat(50_000), n: [1, 2, 3], s: 'Ünïcødé ♞' };
    const packed = await packJson(value);
    expect(packed.length).toBeLessThan(2_000);
    expect(await unpackJson(packed)).toEqual(value);
  });
  it('reads bundles already in the cloud, written with the web gzip stream', async () => {
    const value = { moves: ['e4', 'e5'], note: 'Ünïcødé ♞' };
    const zipped = new Uint8Array(
      await new Response(new Blob([new TextEncoder().encode(JSON.stringify(value))]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
    );
    expect(await unpackJson(btoa(String.fromCharCode(...zipped)))).toEqual(value);
  });
});
