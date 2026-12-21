/// <reference types="vitest/globals" />
import type { EngineEval, EngineLine, Game, Ply } from '@margin/core/types';
import type { LiveEvent } from '@margin/core/engine/types';
import type { ExplainFacts } from '@margin/core/explain/facts';
import { playMove } from '@margin/core/analysis/variation';
import { INITIAL_FEN } from '@margin/core/chess/position';
import { indexAt, monotonePath, seriesPaths } from '../graphPaths';
import { ideaShapes } from '../ideaShapes';
import { barLabel, clockAt, errorPlies, exploreFact, materialBalance, numberedLine } from '../logic';
import { LONG_SENTENCE, estimateLines, panelHeight, phoneLayout } from '../layout';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function ply(index: number, color: 'w' | 'b', clockMs?: number): Ply {
  return { index, color, clockMs } as Ply;
}

describe('numberedLine', () => {
  it('numbers a line from White', () => {
    expect(numberedLine(INITIAL_FEN, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3');
  });
  it('starts a line from Black with an ellipsis', () => {
    expect(numberedLine(AFTER_E4, ['e7e5', 'g1f3'])).toBe('1… e5 2. Nf3');
  });
});

describe('clockAt', () => {
  const game = { timeControl: { baseSec: 180, incSec: 2, raw: '180+2' } } as Game;
  const plies = [ply(0, 'w', 179_000), ply(1, 'b', 178_000), ply(2, 'w', 170_000)];
  it('shows the starting time before a side has moved', () => {
    expect(clockAt(game, plies, 'b', 1)).toBe(180_000);
  });
  it('shows the clock after the side’s latest move up to the cursor', () => {
    expect(clockAt(game, plies, 'w', 2)).toBe(179_000);
    expect(clockAt(game, plies, 'w', 3)).toBe(170_000);
  });
  it('has no clock when the PGN has none', () => {
    expect(clockAt(game, [ply(0, 'w')], 'w', 1)).toBeUndefined();
  });
});

describe('errorPlies', () => {
  const plies = [ply(0, 'w'), ply(1, 'b'), ply(2, 'w'), ply(3, 'b')];
  const classes = [{ cls: 'mistake' }, { cls: 'blunder' }, { cls: 'best' }, { cls: 'inaccuracy' }] as const;
  it('keeps only the owner’s errors when the owner is known', () => {
    expect(errorPlies(classes, plies, 'b')).toEqual([1, 3]);
  });
  it('keeps everyone’s errors otherwise', () => {
    expect(errorPlies(classes, plies, undefined)).toEqual([0, 1, 3]);
  });
});

describe('exploreFact', () => {
  const line = (cpWhite: number, pv: string[]): EngineLine => ({ rank: 1, cpWhite, pvUci: pv });
  const live = (depth: number, l: EngineLine): LiveEvent => ({ id: 'x', fen: '', depth, lines: [l], done: false });
  const r = playMove(undefined, { cursor: 0, gameFen: INITIAL_FEN, gameNext: 'e2e4' }, 'd2d4');
  if (r.kind !== 'variation') throw new Error('expected a variation');
  const mv = r.variation.moves[0]!;

  it('waits for depth 14 before stating the evaluation', () => {
    expect(exploreFact(mv, line(30, ['e2e4']), live(10, line(20, [])), undefined)).toBe('The engine’s top move here was e4.');
    expect(exploreFact(mv, line(30, ['e2e4']), live(14, line(20, [])), undefined)).toBe(
      'After 1. d4 the evaluation goes from +0.3 to +0.2. The engine’s top move here was e4.',
    );
  });
  it('says when the evaluation stays and when the move was the top move', () => {
    expect(exploreFact(mv, line(20, ['d2d4']), live(20, line(20, [])), undefined)).toBe('After 1. d4 the evaluation stays at +0.2. d4 is the engine’s top move here.');
  });
  it('names checkmate', () => {
    expect(exploreFact(mv, undefined, undefined, 'checkmate')).toBe('1. d4 is checkmate.');
  });
});

describe('materialBalance and barLabel', () => {
  it('counts material from the FEN', () => {
    expect(materialBalance(INITIAL_FEN)).toBe(0);
    expect(materialBalance('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(9);
  });
  it('labels mates and pawns', () => {
    expect(barLabel({ rank: 1, mateWhite: -3, pvUci: [] })).toBe('M3');
    expect(barLabel({ rank: 1, cpWhite: -145, pvUci: [] })).toBe('1.4');
  });
});

describe('graph paths', () => {
  it('maps a touch to the nearest position, clamped', () => {
    expect(indexAt(-10, 300, 60)).toBe(0);
    expect(indexAt(151, 300, 60)).toBe(30);
    expect(indexAt(999, 300, 60)).toBe(60);
  });
  it('breaks the series where evaluations are missing', () => {
    const { line, area } = seriesPaths([50, 60, undefined, 40, 30], (i) => i * 10, (v) => v, 100);
    expect(line.match(/M/g)).toHaveLength(2);
    expect(area.match(/Z/g)).toHaveLength(2);
  });
  it('does not overshoot a flat stretch (monotone)', () => {
    const d = monotonePath([
      [0, 0],
      [10, 0],
      [20, 50],
      [30, 50],
    ]);
    const ys = [...d.matchAll(/-?\d+(?:\.\d+)?,(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(50);
  });
});

describe('ideaShapes', () => {
  const base = { cls: 'blunder', threats: [], motifsPlayed: [], motifsMissed: [], replyLineSan: [], bestLineSan: [] } as unknown as ExplainFacts;
  const ev = (pv: string[]): EngineEval => ({ lines: [{ rank: 1, pvUci: pv }] }) as unknown as EngineEval;
  const p = { uci: 'e2e4' } as Ply;
  it('draws the mating line a move allows', () => {
    const shapes = ideaShapes({ ...base, allowsMateIn: 2 }, p, undefined, ev(['d8h4', 'g2g3', 'h4g3', 'h2g3']));
    expect(shapes).toEqual([
      { orig: 'd8', dest: 'h4', brush: 'threat' },
      { orig: 'g2', dest: 'g3', brush: 'threat' },
      { orig: 'h4', dest: 'g3', brush: 'threat' },
    ]);
  });
  it('draws the capture and rings the piece that is lost', () => {
    const shapes = ideaShapes({ ...base, loses: { role: 'knight', square: 'f3' } } as ExplainFacts, p, undefined, ev(['g4f3']));
    expect(shapes).toEqual([
      { orig: 'g4', dest: 'f3', brush: 'threat' },
      { orig: 'f3', brush: 'threat' },
    ]);
  });
});

describe('phoneLayout', () => {
  const screens = [
    { name: 'iPhone 17', w: 402, h: 759, bottom: 34 },
    { name: 'iPhone SE', w: 375, h: 593, bottom: 0 },
    { name: 'iPhone 17 Pro Max', w: 440, h: 830, bottom: 34 },
    { name: 'iPhone 13 mini', w: 375, h: 716, bottom: 34 },
  ];
  for (const sc of screens) {
    it(`fits the board, the rows and the panel on ${sc.name}`, () => {
      const l = phoneLayout(sc.w, sc.h, sc.bottom);
      const c = l.chrome;
      expect(l.size % 8).toBe(0);
      expect(l.size).toBeLessThanOrEqual(sc.w);
      expect(l.size + c.strip * 2 + c.bar + c.graph + c.moves + c.controls + panelHeight(l.panel)).toBeLessThanOrEqual(sc.h);
    });
    it(`keeps room for a long explanation on ${sc.name}, using the best line's row if it must`, () => {
      const { panel } = phoneLayout(sc.w, sc.h, sc.bottom);
      expect(estimateLines(LONG_SENTENCE, sc.w - 32, panel.type.fontSize)).toBeLessThanOrEqual(panel.lines + 1);
    });
  }
  it('gives short phones the compact rows', () => {
    expect(phoneLayout(375, 593, 0).compact).toBe(true);
    expect(phoneLayout(402, 759, 34).compact).toBe(false);
  });
});
