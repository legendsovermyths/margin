import { composeBubble } from '../explain/bubble';
import type { ExplainFacts } from '../explain/facts';
import type { Classification } from '../classify/classify';
import { PassRegistry } from '../pipeline/registry';
import { runPipeline } from '../pipeline/runner';
import { corePasses, type AccuracyOutput, type ClassifyOutput, type EngineOutput, type ExplainOutput, type OpeningOutput, type PhaseOutput } from '../pipeline/passes';
import type { PassServices, PositionRequest } from '../pipeline/types';
import type { EngineEval, Game, Ply, TablebaseResult } from '../types';
import { settledEval } from '../engine/jobs';
import { load, type BenchGame } from './data';
import { fenSearch, type BenchEngine, type Search } from './engine';

/** The app's default budget on the desktop. */
export const NODES = 1_000_000;

export interface Reviewed {
  source: BenchGame;
  game: Game;
  plies: Ply[];
  fens: string[];
  evals: EngineEval[];
  moves: Classification[];
  facts: ExplainFacts[];
  accuracy: AccuracyOutput;
  phase: PhaseOutput;
  opening: OpeningOutput;
  /** The sentence shown for each ply. */
  text: string[];
}

export type Evaluate = PassServices['evaluate'];

/** Evaluate through the bench engine, exactly as the apps ask Stockfish. */
export function engineEvaluate(engine: BenchEngine, nodes = NODES): Evaluate {
  return async (positions, onEach) => {
    const toSearch = (p: PositionRequest): Search => (p.position ? { position: p.position, nodes, multipv: 3 } : fenSearch(p.fen, nodes));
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
  ratingAware?: boolean;
  targets?: string[];
}

export async function review(g: BenchGame, evaluate: Evaluate, o: ReviewOptions = {}): Promise<Reviewed> {
  const { game, plies, fens } = load(g.pgn);
  const services: PassServices = {
    settings: { preset: 'balanced', limits: { nodes: NODES }, multipv: 3, ratingAware: o.ratingAware ?? true },
    probeTablebase: o.probe ?? (async () => null),
    evaluate,
  };
  const { outputs } = await runPipeline(new PassRegistry().register(...corePasses), { load: async () => undefined, save: async () => undefined }, game, plies, services, { targets: o.targets });
  const facts = (outputs.explain as ExplainOutput | undefined)?.facts ?? [];
  const opening = outputs.opening as OpeningOutput;
  return {
    source: g,
    game,
    plies,
    fens,
    evals: (outputs.engine as EngineOutput).evals,
    moves: (outputs.classify as ClassifyOutput).moves,
    facts,
    accuracy: outputs.accuracy as AccuracyOutput,
    phase: outputs.phase as PhaseOutput,
    opening,
    text: facts.map((f, i) => composeBubble(f, { perspective: g.me ? (plies[i]!.color === g.me ? 'you' : 'opponent') : 'neutral', lastBook: opening?.lastBookPly === i }).sentence),
  };
}

export const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '–');
export const ratio = (a: number, b: number) => `${a}/${b} (${pct(a, b)})`;
