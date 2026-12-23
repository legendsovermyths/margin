import { describe, expect, it } from 'vitest';
import { buildGame, parsePgnGames } from '../../chess/pgn';
import type { EngineEval } from '../../types';
import { PassRegistry } from '../registry';
import { runPipeline } from '../runner';
import type { EvaluateOptions, PassServices, PositionRequest } from '../types';
import { corePasses, type ClassifyOutput, type EngineOutput } from './index';

const QUICK = 100;
const DEEP = 1000;
/** An off-book game: positions 0..6. */
const PGN = '[WhiteElo "2300"]\n[BlackElo "2300"]\n\n1. a3 h5 2. h3 a5 3. Ra2 Rh6 *';

/** Centipawns for White, or "#n". */
type Score = number | string | { quick: number; deep: number };
const line = (s: number | string) => (typeof s === 'string' ? { mateWhite: Number(s.slice(1)) } : { cpWhite: s });

/** An engine that knows each position's score, and what a duel says about the move played there. */
function engine(scores: Score[], duels: Record<number, { best: number | string; played: number | string }> = {}) {
  const { game, plies } = buildGame(parsePgnGames(PGN)[0]!, { source: 'pgn', pgn: PGN });
  const fens = [game.initialFen, ...plies.map((p) => p.fenAfter)];
  const calls: { at: number[]; nodes?: number; only?: string[] }[] = [];
  const evaluate = async (ps: PositionRequest[], _onEach?: unknown, _signal?: AbortSignal, o?: EvaluateOptions): Promise<EngineEval[]> => {
    const nodes = o?.limits?.nodes ?? DEEP;
    const index = (p: PositionRequest) => fens.indexOf(p.fen);
    if (!ps.some((p) => p.only)) calls.push({ at: ps.map(index), nodes });
    return ps.map((p) => {
      const i = index(p);
      const base = { engine: 'stockfish', version: '19', limits: { nodes }, multipv: 3, depth: 20 };
      if (p.only) {
        calls.push({ at: [i], nodes, only: p.only });
        const d = duels[i] ?? { best: 0, played: 0 };
        return { ...base, lines: [{ rank: 1, ...line(d.best), pvUci: [p.only[0]!] }, { rank: 2, ...line(d.played), pvUci: [p.only[1]!] }] };
      }
      const s = scores[i] ?? 0;
      // The best move is never the one played.
      return { ...base, lines: [{ rank: 1, ...line(typeof s !== 'object' ? s : nodes === QUICK ? s.quick : s.deep), pvUci: [p.fen.split(' ')[1] === 'w' ? 'g1f3' : 'g8f6'] }] };
    });
  };
  const checking: number[][] = [];
  const services: PassServices = {
    onChecking: (plies) => checking.push(plies),
    settings: { preset: 'fast', quick: { nodes: QUICK }, limits: { nodes: DEEP }, duel: { nodes: DEEP }, multipv: 3, ratingAware: true },
    probeTablebase: async () => null,
    evaluate,
  };
  const run = async () => {
    const { outputs } = await runPipeline(new PassRegistry().register(...corePasses), { load: async () => undefined, save: async () => undefined }, game, plies, services, { targets: ['classify'] });
    return { evals: (outputs.engine as EngineOutput).evals, moves: (outputs.classify as ClassifyOutput).moves };
  };
  return { run, calls, checking };
}

describe('two looks at a game', () => {
  it('searches again only around moves in doubt', async () => {
    const e = engine([0, 0, 0, -200, -200, -200, -200], { 2: { best: 0, played: -200 } });
    const { evals, moves } = await e.run();
    expect(e.checking).toEqual([[2], [2], [2]]);
    expect(e.calls.filter((c) => !c.only)).toEqual([
      { at: [0, 1, 2, 3, 4, 5, 6], nodes: QUICK },
      { at: [2, 3], nodes: DEEP },
    ]);
    expect(evals.map((x) => x.limits.nodes)).toEqual([QUICK, QUICK, DEEP, DEEP, QUICK, QUICK, QUICK]);
    expect(moves[2]).toMatchObject({ cls: 'mistake' });
    expect(moves[2]!.closeCall).toBeUndefined();
  });

  it('follows the doubt when a deeper look moves it to the next move', async () => {
    // Deeper, White's move 2 is worse than it looked. Against the quick look at the next
    // position, that would read as Black giving half of it back.
    const after = { quick: -200, deep: -500 };
    const e = engine([0, 0, 0, after, after, after, after]);
    const { evals, moves } = await e.run();
    expect(e.calls.filter((c) => !c.only).map((c) => c.at)).toEqual([[0, 1, 2, 3, 4, 5, 6], [2, 3], [4]]);
    expect(evals[4]!.limits.nodes).toBe(DEEP);
    expect(moves[3]!.cls).toBe('best');
  });

  it('calls a move an error only when the duel agrees', async () => {
    const scores = [0, 0, 0, -80, -80, -80, -80];
    const agreed = await engine(scores, { 2: { best: 0, played: -90 } }).run();
    expect(agreed.moves[2]).toMatchObject({ cls: 'inaccuracy' });
    const split = await engine(scores, { 2: { best: 0, played: -20 } }).run();
    expect(split.moves[2]).toMatchObject({ cls: 'good', closeCall: true });
    // Both just over the line (5.0 points is 54 centipawns here): no search is that exact.
    const over = await engine([0, 0, 0, -57, -57, -57, -57], { 2: { best: 0, played: -80 } }).run();
    expect(over.moves[2]).toMatchObject({ cls: 'good', closeCall: true });
  });

  it('gives the milder of two errors, and marks an error only the duel sees', async () => {
    const milder = await engine([0, 0, 0, -140, -140, -140, -140], { 2: { best: 0, played: -80 } }).run();
    expect(milder.moves[2]).toMatchObject({ cls: 'inaccuracy' });
    expect(milder.moves[2]!.closeCall).toBeUndefined();
    const hidden = await engine([0, 0, 0, -50, -50, -50, -50], { 2: { best: 0, played: -80 } }).run();
    expect(hidden.moves[2]).toMatchObject({ cls: 'good', closeCall: true });
  });

  it('blames nobody for a mate that was coming anyway, and trusts a mate one search found', async () => {
    const scores = [0, 0, -900, '#-5', '#-5', '#-5', '#-5'];
    const anyway = await engine(scores, { 2: { best: '#-7', played: '#-5' } }).run();
    expect(anyway.moves[2]).toMatchObject({ cls: 'good', matedAnyway: true });
    const avoidable = await engine(scores, { 2: { best: -900, played: -950 } }).run();
    expect(avoidable.moves[2]).toMatchObject({ cls: 'mistake' });
    expect(avoidable.moves[2]!.closeCall).toBeUndefined();
  });

  it('asks for no duel where the answer is plain', async () => {
    const e = engine([0, 0, 0, -600, -600, -600, -600]);
    const { moves } = await e.run();
    expect(moves[2]!.cls).toBe('blunder');
    expect(e.calls.some((c) => c.only)).toBe(false);
  });
});
