import type { Color, EngineEval, Game, MoveClass, Ply } from '@shared/types';
import type { Classification } from '../classify/classify';
import { CLASS_WORD, type ExplainFacts } from '../explain/facts';
import { evalWinWhite, formatEval } from '../maths/winprob';
import type { Phase } from '../phase/divider';
import type { KeyMoment, MomentKind } from '../pipeline/passes/keyMoments';
import type { MaterialOutput } from '../pipeline/passes/material';
import type { TimeOutput } from '../pipeline/passes/time';
import { PRINCIPLES, detectPrinciples, type PrincipleId } from './principles';

export type Side = 'White' | 'Black';

export interface CoachMoment {
  /** Index into the game's plies. */
  ply: number;
  /** "14...Rf8" */
  label: string;
  side: Side;
  player: string;
  kind: MomentKind;
  cls: MoveClass;
  classWord: string;
  /** Evaluations from White's point of view, formatted ("+1.4", "#−2"). */
  evalBefore: string;
  evalAfter: string;
  /** The verified template explanation of the move. */
  explanation: string;
  facts: ExplainFacts;
  phase: Phase;
  /** Centipawns from White's view (mates as ±10000), for checking "winning/losing" claims. */
  cpBefore: number;
  cpAfter: number;
}

export interface CoachPrinciple {
  id: PrincipleId;
  side: Side;
  text: string;
  /** Plies the principle is about. */
  plies: number[];
}

/** The shape of the game, from the engine's win percentages and the clocks. */
export interface CoachArc {
  /** Who was clearly better on average in each phase reached (above 60% / below 40% for White), or 'level'. */
  phases: Partial<Record<Phase, Side | 'level'>>;
  /** How many times a clear advantage (≥ 65%) passed from one side to the other. */
  leadChanges: number;
  /** The winner was clearly losing (≤ 20%) at some point. */
  comeback?: Side;
  /** Sides that got into time trouble. */
  timeTrouble: Side[];
}

/** Everything the coach may talk about, computed by the engine and board code. */
export interface CoachFacts {
  white: { name: string; rating?: number };
  black: { name: string; rating?: number };
  /** The side the app's user played, when known. */
  you?: Side;
  result: string;
  termination?: string;
  winner?: Side;
  opening?: { name: string; leftBook?: string };
  accuracy: { white?: number; black?: number };
  finalPhase: Phase;
  /** Evaluation after the last move (White's view, centipawns). */
  cpFinal: number;
  lastMove?: string;
  moments: CoachMoment[];
  principles: CoachPrinciple[];
  arc: CoachArc;
}

export interface CoachInput {
  game: Game;
  plies: Ply[];
  evals: (EngineEval | undefined)[];
  classes: Classification[];
  facts: ExplainFacts[];
  texts: string[];
  moments: KeyMoment[];
  accuracy?: { white?: number; black?: number };
  opening?: { name?: string; lastBookPly?: number };
  phases: Phase[];
  time?: TimeOutput;
  material?: MaterialOutput;
}

export const sideOf = (c: Color): Side => (c === 'w' ? 'White' : 'Black');
export const moveLabel = (p: Pick<Ply, 'moveNumber' | 'color' | 'san'>) => `${p.moveNumber}${p.color === 'w' ? '.' : '...'}${p.san}`;

function cpOf(ev: EngineEval | undefined): number {
  const l = ev?.lines[0];
  if (!l) return 0;
  if (l.mateWhite !== undefined) return l.mateWhite > 0 ? 10_000 : -10_000;
  return Math.max(-10_000, Math.min(10_000, l.cpWhite ?? 0));
}

function buildArc(i: CoachInput, winner: Side | undefined): CoachArc {
  const wins = i.evals.map((e) => (e ? evalWinWhite(e) : undefined));
  const phases: CoachArc['phases'] = {};
  for (const ph of ['opening', 'middlegame', 'endgame'] as Phase[]) {
    const xs = wins.filter((w, k) => w !== undefined && i.phases[Math.max(0, k - 1)] === ph) as number[];
    if (!xs.length) continue;
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
    phases[ph] = avg > 60 ? 'White' : avg < 40 ? 'Black' : 'level';
  }
  let leadChanges = 0;
  let holder: Side | undefined;
  for (const w of wins) {
    if (w === undefined) continue;
    const now: Side | undefined = w >= 65 ? 'White' : w <= 35 ? 'Black' : undefined;
    if (now && holder && now !== holder) leadChanges++;
    if (now) holder = now;
  }
  let comeback: Side | undefined;
  if (winner) {
    const worst = Math.min(...(wins.filter((w) => w !== undefined) as number[]).map((w) => (winner === 'White' ? w : 100 - w)));
    if (worst <= 20) comeback = winner;
  }
  const timeTrouble = (['w', 'b'] as Color[]).filter((c) => i.time?.hasClocks && i.time.timeTrouble[c].fromPly !== undefined).map(sideOf);
  return { phases, leadChanges, comeback, timeTrouble };
}

const round1 = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 10) / 10);

export function buildCoachFacts(i: CoachInput): CoachFacts {
  const name = (c: Color) => (c === 'w' ? i.game.white.name : i.game.black.name);
  const moments: CoachMoment[] = [...i.moments]
    .sort((a, b) => a.ply - b.ply)
    .filter((m) => i.facts[m.ply] && i.plies[m.ply])
    .map((m) => {
      const p = i.plies[m.ply]!;
      return {
        ply: m.ply,
        label: moveLabel(p),
        side: sideOf(p.color),
        player: name(p.color),
        kind: m.kind,
        cls: m.cls,
        classWord: CLASS_WORD[m.cls],
        evalBefore: formatEval(i.evals[m.ply]?.lines[0]),
        evalAfter: formatEval(i.evals[m.ply + 1]?.lines[0]),
        explanation: i.texts[m.ply] ?? '',
        facts: i.facts[m.ply]!,
        phase: i.phases[m.ply] ?? 'middlegame',
        cpBefore: cpOf(i.evals[m.ply]),
        cpAfter: cpOf(i.evals[m.ply + 1]),
      };
    });
  const hits = detectPrinciples({ plies: i.plies, classes: i.classes, facts: i.facts, result: i.game.result, time: i.time, material: i.material });
  const winner: Side | undefined = i.game.result === '1-0' ? 'White' : i.game.result === '0-1' ? 'Black' : undefined;
  const last = i.plies[i.plies.length - 1];
  const book = i.opening?.lastBookPly;
  const leftBook = book !== undefined && i.plies[book + 1] ? moveLabel(i.plies[book + 1]!) : undefined;
  return {
    white: { name: i.game.white.name, rating: i.game.white.rating },
    black: { name: i.game.black.name, rating: i.game.black.rating },
    you: i.game.myColor ? sideOf(i.game.myColor) : undefined,
    result: i.game.result,
    termination: i.game.termination,
    winner: i.game.result === '1-0' ? 'White' : i.game.result === '0-1' ? 'Black' : undefined,
    opening: i.opening?.name ? { name: i.opening.name, leftBook } : undefined,
    accuracy: { white: round1(i.accuracy?.white), black: round1(i.accuracy?.black) },
    finalPhase: i.phases[i.plies.length - 1] ?? 'opening',
    cpFinal: cpOf(i.evals[i.plies.length]),
    lastMove: last ? moveLabel(last) : undefined,
    moments,
    principles: hits.map((h) => ({ id: h.id, side: sideOf(h.color), text: PRINCIPLES[h.id].text, plies: h.plies })),
    arc: buildArc(i, winner),
  };
}
