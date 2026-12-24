import { isError } from '../classify/classify';
import type { ExplainFacts } from '../explain/facts';
import type { GuideInput } from '../guide/guide';
import type { Phase } from '../phase/divider';
import { PIECE_VALUE } from '../chess/material';
import type { Color } from '../types';

/**
 * Two or three lines on how a game went, without naming a move: how it
 * started, what turned it, whether the lead held, and how it ended. The facts
 * come from the review; `recapText` words them, and a language model may word
 * them more naturally (core/recap/check.ts decides whether that is shown).
 */
export interface RecapFacts {
  /** How the two sides are spoken of. */
  white: Who;
  black: Who;
  /** Undefined for a draw. */
  winner?: Color;
  end: 'checkmate' | 'resignation' | 'time' | 'abandoned' | 'stalemate' | 'repetition' | 'agreement' | 'draw' | 'other';
  /** For a win the position didn't promise: what it looked like for the winner. */
  stood?: 'level' | 'worse';
  /** The position when the opening was over: level, or better for one side. */
  opening?: 'level' | Color;
  /** A clear advantage passed from one side to the other: more than once, or at least four times. */
  swings?: 'some' | 'many';
  /** Sides that were clearly better at some point. */
  led: Color[];
  /** The winner was losing at some point. */
  comeback?: true;
  /** From here on the winner was ahead to the end. */
  turn?: {
    phase: Phase;
    /** The loser's own mistake did it. */
    slip?: true;
    /** The loser's piece that was then captured for nothing. */
    lost?: 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen';
    /** It let the winner force checkmate. */
    mate?: true;
    /** The lead then held for at least five more moves. */
    held?: true;
  };
  /** Draw: the side that had been winning. */
  letGo?: Color;
}

export type Who = 'you' | 'your opponent' | 'White' | 'Black';

const AHEAD = 65;
const WINNING = 80;
/** Said only when a longer search would hardly say otherwise. */
const CLEARLY = 72;
const LEVEL = 58;
const HELD_PLIES = 10;

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

function endOf(g: GuideInput): RecapFacts['end'] {
  const t = g.game.termination ?? '';
  if (g.game.result === '1/2-1/2') return /stalemate/i.test(t) ? 'stalemate' : /repetition/i.test(t) ? 'repetition' : /agree/i.test(t) ? 'agreement' : 'draw';
  if (g.plies.at(-1)?.san.endsWith('#')) return 'checkmate';
  return /resign/i.test(t) ? 'resignation' : /abandon/i.test(t) ? 'abandoned' : /time/i.test(t) ? 'time' : 'other';
}

/** The piece a slip really cost: the reply won it for nothing, and it was taken in the game. */
function pieceLost(f: ExplainFacts | undefined, next: string | undefined): NonNullable<RecapFacts['turn']>['lost'] {
  const p = f?.loses;
  if (!p || p.role === 'king' || f.took || f.lostEitherWay || (f.materialLost ?? 0) < PIECE_VALUE[p.role]) return undefined;
  return next?.includes(`x${p.square}`) ? p.role : undefined;
}

export function recapFacts(g: GuideInput): RecapFacts | undefined {
  const { result, myColor: me } = g.game;
  const n = g.plies.length;
  if (result === '*' || n === 0 || g.winsWhite.length <= n || g.winsWhite.some((x) => x === undefined)) return undefined;
  const who = (c: Color): Who => (me ? (c === me ? 'you' : 'your opponent') : c === 'w' ? 'White' : 'Black');
  const at = (c: Color, i: number) => (c === 'w' ? g.winsWhite[i]! : 100 - g.winsWhite[i]!);
  const leader = (i: number): Color | undefined => (at('w', i) >= CLEARLY ? 'w' : at('b', i) >= CLEARLY ? 'b' : undefined);

  let changes = 0;
  let last: Color | undefined;
  const led = new Set<Color>();
  for (let i = 0; i <= n; i++) {
    const l = leader(i);
    if (!l) continue;
    if (last && l !== last) changes++;
    led.add(l);
    last = l;
  }

  const out: RecapFacts = { white: who('w'), black: who('b'), end: endOf(g), led: [...led] };
  if (changes >= 2) out.swings = changes >= 4 ? 'many' : 'some';
  const over = g.facts.findIndex((f) => f.phase !== 'opening');
  if (over > 0) {
    const o = leader(over) ?? (Math.max(at('w', over), at('b', over)) <= LEVEL ? 'level' : undefined);
    if (o) out.opening = o;
  }

  if (result === '1/2-1/2') {
    const winning = (['w', 'b'] as const).filter((c) => g.winsWhite.slice(0, n).some((_, i) => at(c, i) >= WINNING + 5));
    if (winning.length === 1) out.letGo = winning[0];
    return out;
  }

  const w: Color = result === '1-0' ? 'w' : 'b';
  out.winner = w;
  if (at(w, n) < AHEAD) {
    if (at(w, n) <= 100 - CLEARLY) out.stood = 'worse';
    else if (Math.abs(at(w, n) - 50) <= LEVEL - 50) out.stood = 'level';
    return out;
  }
  led.add(w);
  out.led = [...led];
  let t = n - 1;
  while (t > 0 && at(w, t) >= AHEAD) t--;
  if (at(w, t) >= AHEAD) return out;
  for (let i = 0; i <= t; i++) if (at(w, i) <= 95 - WINNING) out.comeback = true;
  const f = g.facts[t];
  const slip = g.plies[t]!.color === other(w) && isError(g.moves[t]!.cls) && at(w, t + 1) >= CLEARLY;
  const lost = slip ? pieceLost(f, g.plies[t + 1]?.san) : undefined;
  // A game that turned in the opening isn't told from where the opening ended.
  if (f?.phase === 'opening') delete out.opening;
  out.turn = {
    phase: f?.phase ?? 'middlegame',
    ...(slip ? { slip: true as const } : {}),
    ...(lost ? { lost } : {}),
    ...(slip && f?.allowsMateIn && !f.matedAnyway && out.end === 'checkmate' ? { mate: true as const } : {}),
    ...(n - t - 1 >= HELD_PLIES ? { held: true as const } : {}),
  };
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The facts as plain sentences: what is shown without a model, and what a model is given to work from. */
export function recapSentences(f: RecapFacts): string[] {
  const who = (c: Color) => (c === 'w' ? f.white : f.black);
  const was = (c: Color) => `${who(c)} ${who(c) === 'you' ? 'were' : 'was'}`;
  const out: string[] = [];
  const w = f.winner;
  const { swings } = f;

  if (swings) out.push(`It went back and forth: the lead changed hands ${swings === 'many' ? 'several times' : 'more than once'}.`);
  else if (f.opening === 'level') out.push('It was level when the opening was over.');
  else if (f.opening) out.push(`${cap(was(f.opening))} better when the opening was over.`);

  if (!w) {
    const how = { stalemate: 'in stalemate', repetition: 'by repetition', agreement: 'by agreement' }[f.end as string];
    if (f.letGo) out.push(`${cap(was(f.letGo))} winning at one point, but the lead slipped away.`);
    else if (!f.led.length) out.push('Neither side was ever clearly winning.');
    out.push(`It ended in a draw${how && how !== 'in stalemate' ? ` ${how}` : how ? ' by stalemate' : ''}.`);
    return out;
  }

  const l = other(w);
  const t = f.turn;
  if (t) {
    const mistake = who(l) === 'you' ? 'a mistake of yours' : `a mistake by ${who(l)}`;
    const cause = t.mate
      ? `${mistake} in the ${t.phase} allowed a forced checkmate`
      : t.lost
        ? `a mistake in the ${t.phase} cost ${who(l)} a ${t.lost}${t.held ? `, and ${was(w)} ahead from there to the end` : ''}`
        : t.slip
          ? `${mistake} in the ${t.phase} put ${who(w)} ahead${t.held ? `, and ${who(w)} stayed ahead to the end` : ''}`
          : `${who(w)} took the lead in the ${t.phase}${t.held ? ' and kept it to the end' : ''}`;
    // Coming back from losing says more than how the opening went.
    if (f.comeback && !swings) out.splice(0, out.length, `${cap(was(w))} losing at one point, but ${cause}.`);
    else out.push(`${swings || !out.length ? cap(cause) : `Then ${cause}`}.`);
  }

  const L = cap(who(l));
  const they = who(l) === 'you' ? 'you were' : who(l) === 'your opponent' ? 'they were' : `${who(l)} was`;
  const though = f.stood === 'worse' ? `, though ${they} better at the time` : f.stood === 'level' ? ', though the position was still level' : '';
  out.push(
    f.end === 'checkmate' ? `${cap(who(w))} won by checkmate.`
    : f.end === 'resignation' ? `${L} resigned${though}.`
    : f.end === 'time' ? `${L} ran out of time${though}.`
    : f.end === 'abandoned' ? `${L} left the game${though}.`
    : `${cap(who(w))} won${though}.`,
  );
  return out;
}

export const recapText = (f: RecapFacts): string => recapSentences(f).join(' ');

/** Changes whenever the facts, or what a model is asked to do with them, change. */
export function recapStamp(f: RecapFacts): string {
  const s = `${RECAP_VERSION}|${JSON.stringify(f)}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
const RECAP_VERSION = 1;
