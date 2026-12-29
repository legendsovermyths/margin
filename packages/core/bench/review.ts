import { composeBubble } from '../explain/bubble';
import type { ExplainFacts } from '../explain/facts';
import type { Classification } from '../classify/classify';
import { PassRegistry } from '../pipeline/registry';
import { runPipeline } from '../pipeline/runner';
import { corePasses, type AccuracyOutput, type ClassifyOutput, type EngineOutput, type ExplainOutput, type HumanOutput, type VerifyOutput, type OpeningOutput, type PhaseOutput } from '../pipeline/passes';
import type { PassServices, PositionRequest } from '../pipeline/types';
import { ENGINE_PRESETS, type EngineEval, type EnginePreset, type Game, type Ply, type TablebaseResult } from '../types';
import { settledEval } from '../engine/jobs';
import { load, type BenchGame } from './data';
import type { Level } from '../level/rating';
import { humanMoves } from './humanNode';
import { positionSearch, type BenchEngine } from './engine';

/** The setting scored: the desktop's default unless `--preset` says otherwise. */
export const PRESET = (process.argv.find((a) => a.startsWith('--preset='))?.split('=')[1] ?? 'balanced') as EnginePreset;
/** Score the review as it was before doubtful moves were searched twice. */
export const SINGLE = process.argv.includes('--single');
export const NODES = SINGLE ? 1_000_000 : ENGINE_PRESETS[PRESET].nodes;
const QUICK = SINGLE ? NODES : ENGINE_PRESETS[PRESET].quick;

export interface Reviewed {
  source: BenchGame;
  game: Game;
  plies: Ply[];
  fens: string[];
  evals: EngineEval[];
  moves: Classification[];
  facts: ExplainFacts[];
  human: HumanOutput['moves'];
  verify?: VerifyOutput;
  accuracy: AccuracyOutput;
  phase: PhaseOutput;
  opening: OpeningOutput;
  /** Nodes searched for the review, counting a repeated position once. */
  nodes: number;
  /** The sentence shown for each ply. */
  text: string[];
  /** The quieter second line, where there is one. */
  notes: (string | undefined)[];
}

export type Evaluate = PassServices['evaluate'];

/** Evaluate through the bench engine, exactly as the apps ask Stockfish. */
export function engineEvaluate(engine: BenchEngine, nodes = NODES): Evaluate {
  return async (positions, onEach, _signal, opts) => {
    const toSearch = (p: PositionRequest) => positionSearch(p, opts?.limits?.nodes ?? nodes);
    const fixed = positions.map((p) => settledEval(p));
    const evals = await engine.run(positions.filter((_, i) => !fixed[i]).map(toSearch));
    let k = 0;
    return positions.map((_, i) => {
      const ev = fixed[i] ?? evals[k++]!;
      onEach?.(i, ev);
      return ev;
    });
  };
}

export interface ReviewOptions {
  probe?: (fen: string) => Promise<TablebaseResult | null>;
  level?: Level;
  human?: boolean;
  targets?: string[];
}

export async function review(g: BenchGame, evaluate: Evaluate, o: ReviewOptions = {}): Promise<Reviewed> {
  const { game, plies, fens } = load(g.pgn);
  const searched = new Map<string, number>();
  const services: PassServices = {
    settings: { preset: PRESET, quick: { nodes: QUICK }, limits: { nodes: NODES }, duel: { nodes: ENGINE_PRESETS[PRESET].duel }, multipv: 3, level: o.level ?? 'auto' },
    humanMoves: o.human === false ? undefined : humanMoves,
    probeTablebase: o.probe ?? (async () => null),
    evaluate: async (ps, onEach, signal, opts) => {
      if (SINGLE && ps.some((p) => p.only)) return ps.map(() => ({ engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 0, lines: [] }));
      const nodes = opts?.limits?.nodes ?? NODES;
      for (const p of ps) if (!settledEval(p)) searched.set(`${p.fenKey} ${nodes}`, nodes);
      return evaluate(ps, onEach, signal, opts);
    },
  };
  const { outputs } = await runPipeline(new PassRegistry().register(...corePasses), { load: async () => undefined, save: async () => undefined }, game, plies, services, { targets: o.targets });
  const facts = (outputs.explain as ExplainOutput | undefined)?.facts ?? [];
  const opening = outputs.opening as OpeningOutput;
  const bubbles = facts.map((f, i) => composeBubble(f, { perspective: g.me ? (plies[i]!.color === g.me ? 'you' : 'opponent') : 'neutral', lastBook: opening?.lastBookPly === i }));
  return {
    source: g,
    game,
    plies,
    fens,
    evals: (outputs.engine as EngineOutput).evals,
    moves: (outputs.classify as ClassifyOutput).moves,
    facts,
    verify: outputs.verify as VerifyOutput | undefined,
    human: (outputs.human as HumanOutput | undefined)?.moves ?? [],
    accuracy: outputs.accuracy as AccuracyOutput,
    phase: outputs.phase as PhaseOutput,
    opening,
    nodes: [...searched.values()].reduce((a, b) => a + b, 0),
    text: bubbles.map((b) => b.sentence),
    notes: bubbles.map((b) => b.note),
  };
}

export const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '–');
export const ratio = (a: number, b: number) => `${a}/${b} (${pct(a, b)})`;
