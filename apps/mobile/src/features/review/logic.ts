import type { Color, EngineLine, Game, MoveClass, Ply } from '@margin/core/types';
import type { LiveEvent } from '@margin/core/engine/types';
import type { VariationMove } from '@margin/core/analysis/variation';
import type { Perspective } from '@margin/core/explain/bubble';
import { formatEval } from '@margin/core/maths/winprob';
import { pvToSan, sanOfUci } from '@margin/core/chess/position';
import { isError } from '@margin/core/classify/classify';
import { capitalise, formatTc } from '@margin/app/lib/format';

/** Engine depth a line must reach before Margin states facts about a variation move. */
export const FACT_DEPTH = 14;

/** "16. Qg3 Nh5 17. Qg4" from a position's FEN and a UCI line. */
export function numberedLine(fen: string, pv: readonly string[], max = 10): string {
  const sans = pvToSan(fen, pv, max);
  const parts = fen.split(' ');
  let n = Number(parts[5] ?? '1') || 1;
  let white = parts[1] !== 'b';
  const out: string[] = [];
  sans.forEach((san, i) => {
    if (white) out.push(`${n}. ${san}`);
    else out.push(i === 0 ? `${n}… ${san}` : san);
    if (!white) n++;
    white = !white;
  });
  return out.join(' ');
}

/** A player's clock after their latest move up to `cursor`; the starting time before their first move. */
export function clockAt(game: Game, plies: readonly Ply[], color: Color, cursor: number): number | undefined {
  for (let i = Math.min(cursor, plies.length) - 1; i >= 0; i--) {
    const p = plies[i]!;
    if (p.color === color) return p.clockMs;
  }
  if (game.timeControl.baseSec && plies.some((x) => x.clockMs !== undefined)) return game.timeControl.baseSec * 1000;
  return undefined;
}

/** Ply indices of errors to retry: the owner's when known, everyone's otherwise. */
export function errorPlies(classes: readonly { cls: MoveClass }[] | undefined, plies: readonly Ply[], mine: Color | undefined): number[] {
  return (classes ?? []).map((m, i) => (isError(m.cls) && (!mine || plies[i]?.color === mine) ? i : -1)).filter((i) => i >= 0);
}

export function perspectiveOf(mine: Color | undefined, mover: Color): Perspective {
  return !mine ? 'neutral' : mover === mine ? 'you' : 'opponent';
}

/** How the game ended, as words after "won" or "drew": "by checkmate", "on time"; empty when the PGN doesn't say. */
export function endedBy(termination: string | undefined): string {
  const t = (termination ?? '').toLowerCase();
  if (!t || t === 'normal' || t === 'unterminated') return '';
  if (t.includes('time')) return 'on time';
  if (t.includes('abandon')) return 'by abandonment';
  if (t.includes('50-move') || t.includes('50 move')) return 'by the 50-move rule';
  const by = /(?:won|drawn) by ([a-z -]+)$/.exec(t);
  return by ? `by ${by[1]!.trim()}` : '';
}

/**
 * The summary's headline: "You lost to IndigoEquipment" when the library
 * owner played (how it ended goes on the line below, `resultDetail`), and
 * "IndigoEquipment won by checkmate" otherwise.
 */
export function resultHeadline(game: Pick<Game, 'result' | 'termination' | 'white' | 'black' | 'myColor'>): string {
  const how = endedBy(game.termination);
  const tail = how ? ` ${how}` : '';
  const { white, black, result, myColor } = game;
  if (result === '*') return `${white.name} against ${black.name}`;
  if (myColor) {
    const opp = (myColor === 'w' ? black : white).name;
    if (result === '1/2-1/2') return `You drew with ${opp}`;
    return (result === '1-0') === (myColor === 'w') ? `You beat ${opp}` : `You lost to ${opp}`;
  }
  if (result === '1/2-1/2') return `${white.name} and ${black.name} drew${tail}`;
  const [winner, loser] = result === '1-0' ? [white, black] : [black, white];
  return how ? `${winner.name} won${tail}` : `${winner.name} beat ${loser.name}`;
}

/** Under a "You …" headline: how and when the game ended, "By checkmate in 14 moves". Empty when the headline already says it. */
export function resultDetail(game: Pick<Game, 'result' | 'termination' | 'myColor'>, lastMoveNumber: number | undefined): string {
  if (!game.myColor || game.result === '*') return '';
  const how = endedBy(game.termination);
  const when = lastMoveNumber ? `in ${lastMoveNumber} ${lastMoveNumber === 1 ? 'move' : 'moves'}` : '';
  const text = [how, when].filter(Boolean).join(' ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/** "Rapid 10 min", "Blitz 3+2", "Daily 1 day". */
export function timeControlLabel(game: Pick<Game, 'timeClass' | 'timeControl'>): string {
  const tc = game.timeControl;
  const clock = !tc.dailySec && tc.baseSec && !tc.incSec && tc.baseSec % 60 === 0 ? `${tc.baseSec / 60} min` : formatTc(tc);
  if (clock === '–' || clock === '-') return game.timeClass === 'unknown' ? '' : capitalise(game.timeClass);
  if (game.timeClass === 'unknown') return clock;
  return `${capitalise(game.timeClass)} ${clock}`;
}

/** One or two sentences of engine facts about the variation move on the board; never a grade. */
export function exploreFact(mv: VariationMove, before: EngineLine | undefined, live: LiveEvent | undefined, terminal: string | undefined): string {
  const parts = mv.fenBefore.split(' ');
  const name = `${parts[5] ?? '1'}${parts[1] === 'w' ? '.' : '…'} ${mv.san}`;
  if (terminal === 'checkmate') return `${name} is checkmate.`;
  if (terminal === 'stalemate') return `${name} is stalemate.`;
  const out: string[] = [];
  const after = live && live.depth >= FACT_DEPTH ? live.lines[0] : undefined;
  if (before && after) {
    const [b, a] = [formatEval(before), formatEval(after)];
    out.push(b === a ? `After ${name} the evaluation stays at ${a}.` : `After ${name} the evaluation goes from ${b} to ${a}.`);
  }
  const best = before?.pvUci[0];
  if (best) {
    const bestSan = sanOfUci(mv.fenBefore, best);
    if (best === mv.uci) out.push(`${mv.san} is the engine’s top move here.`);
    else if (bestSan) out.push(`The engine’s top move here was ${bestSan}.`);
  }
  return out.length ? out.join(' ') : `${name}. Stockfish is checking the position.`;
}

export function deepLine(x: { line: EngineLine; depth: number } | undefined): EngineLine | undefined {
  return x && x.depth >= FACT_DEPTH ? x.line : undefined;
}

/** Keep "d-pawn" and "O-O" together when the text wraps. */
export function noBreak(s: string): string {
  return s.replace(/\b([a-h])-pawn/g, '$1\u2011pawn').replace(/O-O(-O)?/g, (m) => m.replace(/-/g, '\u2011'));
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Material on the board in points, White minus Black, read from the FEN's placement. */
export function materialBalance(fen: string): number {
  let b = 0;
  for (const ch of fen.split(' ')[0] ?? '') {
    const v = VALUE[ch.toLowerCase()];
    if (v) b += ch === ch.toLowerCase() ? -v : v;
  }
  return b;
}
