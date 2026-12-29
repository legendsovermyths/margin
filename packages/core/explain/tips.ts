import type { ExplainFacts } from './facts';
import { primaryMotif } from './phrases';

/**
 * One habit that would have caught the mistake, for the player's own errors.
 * Chosen from the reason the explanation gives, so it never points somewhere
 * else, and worded as something to do at the board.
 */
export type TipId =
  | 'checks-first'
  | 'their-checks'
  | 'can-it-be-taken'
  | 'what-it-guarded'
  | 'what-attacks'
  | 'free-pieces'
  | 'two-targets'
  | 'on-a-line'
  | 'if-you-passed'
  | 'line-behind'
  | 'king-pawns'
  | 'way-out'
  | 'few-squares'
  | 'king-safe'
  | 'bring-out'
  | 'before-taking'
  | 'winning-draw';

export const TIPS: Record<TipId, string> = {
  'checks-first': 'Look at every check you can give before anything else.',
  'their-checks': 'Before you move, look at every check your opponent would have after it.',
  'can-it-be-taken': 'Before you let go of a piece, look at who can take it on its new square.',
  'what-it-guarded': 'Before moving a piece, ask what it was protecting.',
  'what-attacks': 'After every move your opponent makes, ask what it attacks.',
  'free-pieces': 'Before every move, look for anything you can take.',
  'two-targets': 'Look for one move that attacks two things at once.',
  'on-a-line': 'Look for two of their pieces on one line: a rook, bishop or queen may hit both.',
  'if-you-passed': 'Ask what your opponent would play if you did nothing.',
  'line-behind': 'Before moving a piece, look at what stands behind it.',
  'way-out': 'Before a piece goes forward, check that it can get back.',
  'few-squares': 'Look for pieces of theirs that have nowhere to go.',
  'king-pawns': 'Leave the pawns in front of your castled king alone unless you have to move them.',
  'king-safe': 'Get your king to safety before you start anything else.',
  'bring-out': "When nothing is under attack, bring out a piece that hasn't moved yet.",
  'before-taking': 'Before you take, count what gets taken back.',
  'winning-draw': 'When you are winning, check that your move neither repeats the position nor leaves your opponent with no move.',
};

const ERROR = new Set(['inaccuracy', 'mistake', 'blunder', 'miss']);
const TWO = new Set(['fork', 'discovered-attack', 'discovered-check', 'double-check']);
const TRAP = new Set(['trapped']);
const LINE = new Set(['pin', 'skewer']);

const isCheck = (san: string | undefined) => /[+#]$/.test(san ?? '');
/** What would have led to a winning move: looking at captures, or at checks. A quiet one needs neither. */
const found = (best: string): TipId | undefined => (best.includes('x') ? 'free-pieces' : isCheck(best) ? 'checks-first' : undefined);

/** `finer`: also for a finer point, which isn't an error. */
export function tipFor(f: ExplainFacts, finer = false): TipId | undefined {
  if (!ERROR.has(f.cls) && !finer) return undefined;
  if (f.draws === 'repetition' || f.draws === 'stalemate') return 'winning-draw';
  // A tip has to fit the move it would have found or stopped, not only the outcome.
  const best = f.bestSan ?? '';
  if (f.missedMateIn !== undefined || f.fasterMateIn !== undefined) return isCheck(best) ? 'checks-first' : undefined;
  if (f.allowsMateIn !== undefined) return f.matedAnyway ? undefined : isCheck(f.replyLineSan[0]) ? 'their-checks' : 'if-you-passed';
  if (f.hastensMate) return isCheck(f.replyLineSan[0]) ? 'their-checks' : 'if-you-passed';
  if (f.lostEitherWay) return undefined;

  const missed = primaryMotif(f.motifsMissed);
  const lost = Math.max(f.materialLost ?? 0, f.lineLoss?.net ?? 0, f.loose || f.ignoredThreat ? 1 : 0);
  const gain = Math.max(f.missedWin?.net ?? 0, missed?.gain ?? 0);
  if ((f.cls === 'miss' && gain > 0) || (gain >= 2 && gain > lost)) return missed && TWO.has(missed.kind) ? 'two-targets' : missed && LINE.has(missed.kind) ? 'on-a-line' : (missed && TRAP.has(missed.kind)) || f.trapped?.missed ? 'few-squares' : found(best);
  if (f.ignoredThreat) return 'what-attacks';
  if (f.opensLine) return 'line-behind';
  if (f.trapped && !f.trapped.missed) return 'way-out';
  if (f.took && (f.loose?.cause === 'moved' || f.loses || f.materialLost)) return 'before-taking';
  if (f.loose) return f.loose.cause === 'moved' ? 'can-it-be-taken' : f.loose.cause === 'defender' ? 'what-it-guarded' : 'if-you-passed';
  if (f.threat?.mateIn) return isCheck(f.threat.lineSan[0]) ? 'their-checks' : 'if-you-passed';
  if (f.loses || f.materialLost || f.threat || f.lineLoss) return 'if-you-passed';
  if (gain > 0) return found(best);
  if (f.kingCover) return 'king-pawns';
  if (f.outlook?.kind === 'king' && f.outlook.gives) return 'king-safe';
  if (f.phase === 'opening' && f.bestIdeas?.some((i) => i.kind === 'develops')) return 'bring-out';
  if (f.phase !== 'endgame' && f.bestIdeas?.some((i) => i.kind === 'castles')) return 'king-safe';
  return undefined;
}

/** The tip that would have helped most over a game: the one behind the most winning chances lost, on the player's own errors. */
export function takeaway(facts: readonly ExplainFacts[], side: 'White' | 'Black'): { tip: TipId; plies: number[] } | undefined {
  const by = new Map<TipId, { lost: number; plies: number[] }>();
  for (const f of facts) {
    const tip = f.side === side ? tipFor(f) : undefined;
    if (!tip) continue;
    const t = by.get(tip) ?? { lost: 0, plies: [] };
    by.set(tip, { lost: t.lost + f.lossPct, plies: [...t.plies, f.ply] });
  }
  // Something that happened twice is a habit; a single big slip may not be.
  const best = [...by].sort(([, a], [, b]) => b.lost * Math.sqrt(b.plies.length) - a.lost * Math.sqrt(a.plies.length))[0];
  return best && { tip: best[0], plies: best[1].plies };
}
