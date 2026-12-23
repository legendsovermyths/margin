import { describe, expect, it } from 'vitest';
import type { EngineLine } from '../types';
import { speakable } from './speak';
import { findThreat } from './threat';

const line = (pvUci: string[], s: Partial<EngineLine> = { cpWhite: 100 }): EngineLine => ({ rank: 1, pvUci, ...s });

describe("what's the threat?", () => {
  // After 15...a5 the queen on f3 attacks d5. White to move, and the same position with Black to move.
  const whites = 'r2q1rk1/2p1b2p/5pp1/p2pp3/6P1/2NP1Q1P/PPP2P2/R4RK1 w - - 0 16';
  const blacks = whites.replace(' w ', ' b ');
  const wins = line(['f3d5', 'g8g7', 'a1e1', 'a8b8', 'd5d8', 'f8d8', 'c3d1', 'e7c5']);
  const quiet = line(['a1e1', 'c7c6'], { cpWhite: 20 });
  /** The two searches it makes, in order. */
  const ask = (first: EngineLine, second: EngineLine, me?: 'white' | 'black', fen = blacks) => {
    const answers = [first, second];
    return findThreat(fen, async () => ({ engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 20, lines: [answers.shift()!] }), me);
  };

  it('names what is won, from the reader’s side, when both searches agree', async () => {
    expect((await ask(wins, wins))!.text).toBe('White threatens Qxd5+, which wins the pawn on d5.');
    expect(await ask(wins, wins, 'black')).toEqual({ text: 'Your opponent threatens Qxd5+, which wins the pawn on d5.', uci: 'f3d5', side: 'white' });
    // On the opponent's own turn it is what they can play now.
    expect((await ask(wins, wins, 'black', whites))!.text).toBe('Your opponent can play Qxd5+, which wins the pawn on d5.');
  });
  it("doesn't claim what only one of them sees", async () => {
    expect((await ask(wins, line(['f3d5', 'g8g7', 'd5a5', 'a8a5'], { cpWhite: -700 })))!.text).toBe('Nothing is certain, but keep an eye on Qxd5+.');
    expect((await ask(quiet, wins))!.text).toBe('Nothing is certain, but keep an eye on Qxd5+.');
  });
  it('puts mate first, and says so when there is nothing', async () => {
    const mate = line(['f3f6'], { mateWhite: 1 });
    expect((await ask(mate, mate, 'black'))!.text).toBe('Your opponent threatens Qxf6, checkmate.');
    expect(await ask(quiet, quiet, 'black')).toEqual({ text: 'No threat stands out.', side: 'white' });
    expect((await ask(quiet, quiet, 'black', '4k3/8/8/8/8/8/4R3/4K3 b - - 0 1'))!.text).toBe("It's check, so that comes first.");
  });
});

describe('reading aloud', () => {
  it('says moves in words and leaves squares alone', () => {
    expect(speakable('Qf3 attacked the pawn on d5: Qxd5+ wins it. Better was O-O.')).toBe('queen f3 attacked the pawn on d5: queen takes d5 with check wins it. Better was castles kingside.');
    expect(speakable('exd5, then Nbd7 and a8=Q#')).toBe('e takes d5, then knight b d7 and a8, promotes to a queen, checkmate');
    expect(speakable('The game turned on 26. Rfe1.')).toBe('The game turned on move 26, rook f e1.');
    expect(speakable('This allows mate in 3. Better was c6.')).toBe('This allows mate in 3. Better was c6.');
    expect(speakable('From 10… h6 on')).toBe('From move 10, h6 on');
  });
});
