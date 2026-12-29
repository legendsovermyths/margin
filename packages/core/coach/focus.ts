import { TIPS, type TipId } from '../explain/tips';
import { gradedAlike, type GameSummary } from '../pipeline/passes/summary';
import { fisher } from '../play/chance';
import { rangeOf, WON } from '../play/play';
import type { Color } from '../types';

/**
 * The one thing worth working on now: whatever has cost the most points over
 * the last games. It is kept while it is being worked on, and measured against
 * how things were before.
 */
export type FocusId = 'finish' | TipId;

/** As kept and synced: what, since when, and how often it went wrong in the games before. */
export interface KeptFocus {
  id: FocusId;
  since: number;
  base: Tally;
}

/** Games in which it went wrong, of those with an occasion for it. */
export interface Tally {
  bad: number;
  of: number;
}

export interface FocusChoice {
  id: FocusId;
  title: string;
  /** Why this one: what it has cost. */
  why: string;
  tally: Tally;
  /** Game points it cost, in all. */
  cost: number;
}

export interface Progress {
  since: Tally;
  base: Tally;
  text: string;
  /** Enough games to say, and clearly better than before: time for something new. */
  done?: true;
}

const WINDOW = 40;
/** Games with an occasion for it, and how many went wrong, before it can be the focus. */
const ENOUGH = 8;
const OFTEN = 3;
/** Occasions since it began before it is judged. */
const JUDGE = 10;

type Mine = GameSummary & { myColor: Color };
const mineOf = (summaries: readonly GameSummary[]) => summaries.filter((s): s is Mine => !!s.myColor && s.result !== '*').sort((a, b) => b.playedAt - a.playedAt);

const TITLE: Record<FocusId, string> = { finish: 'Finish the games you’re winning', ...TIPS };

/** What became of one game, for one focus: undefined when it had no occasion for it. */
function lookAt(id: FocusId, s: Mine): { bad: boolean; cost: number } | undefined {
  if (id === 'finish') {
    if (!s.play || rangeOf(s.play, s.myColor).high < WON) return undefined;
    const score = s.result === '1/2-1/2' ? 0.5 : (s.result === '1-0') === (s.myColor === 'w') ? 1 : 0;
    return { bad: score < 1, cost: 1 - score };
  }
  if (!s.slips) return undefined;
  const slips = s.slips.filter((x) => x.color === s.myColor && !x.finer && x.tip === id);
  return { bad: slips.length > 0, cost: slips.reduce((a, x) => a + x.lost, 0) / 100 };
}

function tallyOf(id: FocusId, games: readonly Mine[]): Tally & { cost: number } {
  const seen = games.flatMap((s) => lookAt(id, s) ?? []);
  return { bad: seen.filter((x) => x.bad).length, of: seen.length, cost: seen.reduce((a, x) => a + x.cost, 0) };
}

/** Chances lost, added up to whole games: 100 points of winning chances are one win. */
const wins = (x: number) => (x < 0.75 ? 'less than one win' : x < 1.5 ? 'about one win' : `about ${Math.round(x)} wins`);

/** Everything that could be the focus, costliest first. */
export function focusChoices(summaries: readonly GameSummary[], since = 0): FocusChoice[] {
  const games = mineOf(summaries).filter((s) => s.playedAt >= since).slice(0, WINDOW);
  return (['finish', ...(Object.keys(TIPS) as TipId[])] as FocusId[])
    .map((id) => ({ id, ...tallyOf(id, games) }))
    .filter((c) => c.of >= ENOUGH && c.bad >= OFTEN)
    .sort((a, b) => b.cost - a.cost)
    .map(({ id, bad, of, cost }) => ({
      id,
      title: TITLE[id],
      why: id === 'finish' ? `You were winning in ${of} of your last ${games.length} games, and ${bad} of those weren’t won. That is ${wins(cost)} let go.` : `It would have helped in ${bad} of your last ${of} games, and the chances it cost add up to ${wins(cost)}.`,
      tally: { bad, of },
      cost,
    }));
}

export const focusTitle = (id: FocusId): string => TITLE[id];

export function startFocus(c: Pick<FocusChoice, 'id' | 'tally'>, now: number): KeptFocus {
  return { id: c.id, since: now, base: c.tally };
}

/** How it has gone since. Only games played after it began count. */
export function progressOf(f: KeptFocus, summaries: readonly GameSummary[]): Progress {
  const mine = mineOf(summaries);
  const after = mine.filter((s) => s.playedAt > f.since);
  const { bad, of } = tallyOf(f.id, after);
  const since = { bad, of };
  // Counted again from the games themselves, because an updated review can grade them differently now.
  const earlier = mine.filter((s) => s.playedAt <= f.since).slice(0, WINDOW);
  const again = tallyOf(f.id, earlier);
  const base = again.of >= f.base.of ? { bad: again.bad, of: again.of } : f.base;
  // Winning a won game is the same by any rules.
  const comparable = f.id === 'finish' || gradedAlike([...after, ...earlier]);
  const good = (t: Tally) => `${t.of - t.bad} of ${t.of}`;
  const finish = f.id === 'finish';
  if (!of) return { since, base, text: finish ? 'No winning position since you started on this.' : 'No reviewed games since you started on this.' };
  const now = finish ? `Since you started on this you’ve won ${good(since)} winning positions.` : `Since you started on this it came up in ${bad} of ${of} ${of === 1 ? 'game' : 'games'}.`;
  const before = finish ? `Before, ${good(base)}.` : `Before, in ${base.bad} of ${base.of}.`;
  const better = comparable && of >= JUDGE && fisher(base.bad, base.of, bad, of) < 0.1;
  const worse = comparable && of >= JUDGE && fisher(bad, of, base.bad, base.of) < 0.1;
  return { since, base, text: `${now} ${before}${better ? ' That is real progress.' : worse ? ' It’s costing you more than before.' : of < JUDGE ? ' Too early to tell.' : comparable ? '' : ' Older reviews were graded by other rules: update them in Patterns to compare.'}`, ...(better ? { done: true as const } : {}) };
}

/** The tactic that trains a focus in puzzles (a theme of trainer/focus.ts). */
export const FOCUS_THEME: Partial<Record<FocusId, string>> = {
  finish: 'mateIn2',
  'checks-first': 'mateIn2',
  'their-checks': 'mateIn2',
  'can-it-be-taken': 'hangingPiece',
  'what-it-guarded': 'capturingDefender',
  'what-attacks': 'hangingPiece',
  'free-pieces': 'hangingPiece',
  'before-taking': 'hangingPiece',
  'two-targets': 'fork',
  'on-a-line': 'pin',
  'line-behind': 'discoveredAttack',
  'way-out': 'trappedPiece',
  'few-squares': 'trappedPiece',
};
