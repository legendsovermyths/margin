import { chesscomToLichess } from '../level/rating';
import type { GameSummary } from '../pipeline/passes/summary';
import type { OwnGame } from '../journey/ratings';
import type { TimeClass } from '../types';
import { measuresOf, type MeasureId } from './measures';
import peerData from './peers.json';

/**
 * How a player plays: measured, compared with players at the same level
 * (bench/peers.ts), and called a trait only when chance alone would rarely
 * produce the difference. Everything else is shown as the plain number it is.
 */
export interface Trait {
  id: MeasureId;
  label: string;
  /** Your figure and theirs, in words: "70%", "11 seconds". */
  value: string;
  peers?: string;
  /** What was counted: "of 30 games in which you were losing". */
  basis: string;
  games: number;
  verdict: 'more' | 'less' | 'usual' | 'few';
  /** One sentence on what it means, when it is a trait. */
  text?: string;
  /** Games that show it best. */
  examples: string[];
  /** How far from usual, in standard errors. */
  z?: number;
}

export interface Style {
  /** Reviewed games it rests on. */
  games: number;
  timeClass: TimeClass;
  /** "You fight back more than most, and take your time." */
  headline: string;
  /** There are players at your level to compare with. */
  compared: boolean;
  traits: Trait[];
}

interface Def {
  id: MeasureId;
  label: string;
  value(mean: number, baseMs: number): string;
  /** Games with an occasion for it. */
  basis(n: number): string;
  fewest: number;
  more: string;
  less: string;
  /** For the headline. */
  is: [more: string, less: string];
  /** It either happened in a game or didn't, so there are games to show for it. */
  show?: true;
}

const pct = (x: number) => `${Math.round(100 * x)}%`;
const of = (n: number, what: string) => `${n} ${n === 1 ? 'game' : 'games'} ${what}`;

const DEFS: Def[] = [
  { id: 'fightback', label: 'Fighting back', value: pct, basis: (n) => `got back to level, of ${of(n, 'in which you were losing')}`, fewest: 10, show: true, more: 'You get back into lost games more often than most at your level.', less: 'Once you’re losing, you get back into the game less often than most at your level.', is: ['fight back more than most', 'rarely get back into lost games'] },
  { id: 'finish', label: 'Finishing', value: pct, basis: (n) => `won, of ${of(n, 'in which you were winning')}`, fewest: 10, show: true, more: 'When you’re winning, you bring it home more often than most at your level.', less: 'You let more won games slip than most at your level.', is: ['finish what you start', 'let won games slip'] },
  { id: 'save', label: 'Saving lost games', value: pct, basis: (n) => `won or drew, of ${of(n, 'that were nearly lost')}`, fewest: 10, show: true, more: 'You save more lost games than most at your level.', less: 'You save fewer lost games than most at your level.', is: ['save lost games', 'seldom save a lost game'] },
  { id: 'pace', label: 'Pace', value: (x, base) => `${((x * base) / 1_000_000).toFixed(1)} s a move`, basis: (n) => `over ${of(n, 'with a clock')}`, fewest: 10, more: 'You take more time over each move than most at your level.', less: 'You play faster than most at your level.', is: ['take your time', 'play fast'] },
  { id: 'forward', label: 'Going forward', value: (x) => `${Math.round(x)}%`, basis: (n) => `of your moves landed in their half, over ${of(n, '')}`.trim(), fewest: 10, more: 'You bring your pieces into their half more than most at your level.', less: 'You stay in your own half more than most at your level.', is: ['play forward', 'play from behind your own lines'] },
  { id: 'checks', label: 'Checks per 100 moves', value: (x) => x.toFixed(1), basis: (n) => `over ${of(n, '')}`.trim(), fewest: 10, more: 'You give more checks than most at your level.', less: 'You give fewer checks than most at your level.', is: ['like giving check', 'give few checks'] },
  { id: 'castleEarly', label: 'Castling early', value: pct, basis: (n) => `castled by move 10, of ${of(n, '')}`.trim(), fewest: 10, more: 'You get your king safe earlier than most at your level.', less: 'You leave your king in the middle longer than most at your level.', is: ['get your king safe early', 'leave your king in the middle'] },
  { id: 'keepPieces', label: 'Keeping pieces on', value: (x) => x.toFixed(1), basis: (n) => `of 14 pieces left after move 20, over ${of(n, 'that long')}`, fewest: 10, more: 'You keep more pieces on the board than most at your level.', less: 'You trade pieces more than most at your level.', is: ['keep the pieces on', 'like to trade pieces'] },
  { id: 'opening', label: 'Opening', value: (x) => x.toFixed(0), basis: (n) => `accuracy, over ${of(n, '')}`.trim(), fewest: 10, more: 'Your openings are more accurate than most at your level.', less: 'Your openings are less accurate than most at your level.', is: ['start well', 'lose ground in the opening'] },
  { id: 'middlegame', label: 'Middlegame', value: (x) => x.toFixed(0), basis: (n) => `accuracy, over ${of(n, 'that got there')}`, fewest: 10, more: 'Your middlegames are more accurate than most at your level.', less: 'Your middlegames are less accurate than most at your level.', is: ['are at your best in the middlegame', 'lose ground in the middlegame'] },
  { id: 'endgame', label: 'Endgame', value: (x) => x.toFixed(0), basis: (n) => `accuracy, over ${of(n, 'that got there')}`, fewest: 10, more: 'Your endgames are more accurate than most at your level.', less: 'Your endgames are less accurate than most at your level.', is: ['are strong in the endgame', 'lose ground in the endgame'] },
];

const WINDOW = 60;
/** Reviewed games before anything is said. */
export const STYLE_NEEDS = 10;
/** Standard errors from usual before it is a trait: chance does that about once in a hundred times. */
const TRAIT = 2.58;
const EXAMPLES = 3;

type Peers = Record<string, Record<string, Partial<Record<MeasureId, [mean: number, sd: number]>>>>;

/** What players at this rating (Lichess scale) do, between the measured levels. */
export function peersAt(timeClass: TimeClass, rating: number | undefined, id: MeasureId): { mean: number; sd: number } | undefined {
  const table = (peerData as unknown as Peers)[timeClass === 'classical' || timeClass === 'daily' ? 'rapid' : timeClass];
  if (!table || rating === undefined) return undefined;
  const at = Object.entries(table).flatMap(([band, row]) => (row[id] ? [{ band: Number(band), row: row[id] }] : [])).sort((a, b) => a.band - b.band);
  if (!at.length || rating < at[0]!.band - 150 || rating > at.at(-1)!.band + 150) return undefined;
  const hi = at.find((x) => x.band >= rating) ?? at.at(-1)!;
  const lo = [...at].reverse().find((x) => x.band <= rating) ?? at[0]!;
  const t = hi.band === lo.band ? 0 : (rating - lo.band) / (hi.band - lo.band);
  return { mean: lo.row[0] + t * (hi.row[0] - lo.row[0]), sd: lo.row[1] + t * (hi.row[1] - lo.row[1]) };
}

export function styleOf(games: readonly OwnGame[], summaries: readonly GameSummary[], timeClass: TimeClass, clock: (gameId: string) => number | undefined): Style | undefined {
  const reviews = new Map(summaries.map((s) => [s.gameId, s]));
  const own = games
    .filter((g) => g.timeClass === timeClass && g.myColor && reviews.get(g.id)?.play)
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, WINDOW);
  if (own.length < STYLE_NEEDS) return undefined;
  const onChesscom = own.filter((g) => g.source === 'chesscom').length * 2 >= own.length;
  const ratings = own.flatMap((g) => (g.myColor === 'w' ? g.white : g.black).rating ?? []);
  const mine = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : undefined;
  const rating = mine === undefined ? undefined : onChesscom ? chesscomToLichess(mine) : mine;
  const measured = own.map((g) => {
    const s = reviews.get(g.id)!;
    const baseMs = clock(g.id);
    return { id: g.id, baseMs, m: measuresOf({ myColor: g.myColor!, result: g.result, termination: g.termination, timeClass, play: s.play!, baseMs, accuracyByPhase: s.accuracyByPhase }) };
  });
  const bases = measured.flatMap((x) => x.baseMs ?? []).sort((a, b) => a - b);
  const base = bases[bases.length >> 1] ?? 0;

  const traits = DEFS.flatMap((d): Trait[] => {
    const xs = measured.flatMap((x) => (x.m[d.id] === undefined ? [] : [{ id: x.id, v: x.m[d.id]! }]));
    if (!xs.length) return [];
    const mean = xs.reduce((a, x) => a + x.v, 0) / xs.length;
    const peers = peersAt(timeClass, rating, d.id);
    const z = peers && peers.sd ? (mean - peers.mean) / (peers.sd / Math.sqrt(xs.length)) : undefined;
    const verdict = xs.length < d.fewest || z === undefined ? 'few' : z >= TRAIT ? 'more' : z <= -TRAIT ? 'less' : 'usual';
    const text = verdict === 'more' || verdict === 'less' ? d[verdict] : undefined;
    // The latest games that show it: those where it happened, or where it didn't.
    const examples = d.show && text ? xs.filter((x) => x.v === (verdict === 'more' ? 1 : 0)).slice(0, EXAMPLES).map((x) => x.id) : [];
    return [{ id: d.id, label: d.label, value: d.value(mean, base), ...(peers ? { peers: d.value(peers.mean, base) } : {}), basis: d.basis(xs.length), games: xs.length, verdict, ...(text ? { text } : {}), examples, ...(z === undefined ? {} : { z }) }];
  });
  // What stands out most comes first; the rest keep their order.
  const far = (t: Trait) => (t.text ? Math.abs(t.z!) : 0);
  return { games: own.length, timeClass, compared: traits.some((t) => t.peers), headline: headline(traits), traits: [...traits].sort((a, b) => far(b) - far(a)) };
}

/** The two strongest traits in a sentence, or that there are none yet. */
function headline(traits: readonly Trait[]): string {
  // Saving lost games and fighting back are nearly the same thing.
  const strong = traits.filter((t) => t.text && t.id !== 'save').sort((a, b) => Math.abs(b.z!) - Math.abs(a.z!)).slice(0, 2);
  const say = strong.map((t) => DEFS.find((d) => d.id === t.id)!.is[t.verdict === 'more' ? 0 : 1]);
  if (!traits.some((t) => t.peers)) return 'Your play in numbers. There are too few players at your level to compare them with.';
  if (!say.length && !traits.some((t) => t.verdict === 'usual')) return 'It’s too early to say how you play.';
  if (!say.length) return 'You play much like others at your level: nothing stands out by more than chance yet.';
  return `You ${say.join(', and you ')}.`;
}
