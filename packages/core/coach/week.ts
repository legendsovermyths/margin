import { CLASS_NAME, type Milestone } from '../journey/milestones';
import type { OwnGame, RatedGame } from '../journey/ratings';
import { scoreOf } from '../journey/ratings';
import { TIPS, type TipId } from '../explain/tips';
import type { GameSummary } from '../pipeline/passes/summary';
import { rangeOf, WON } from '../play/play';
import { weekStart } from '../trainer/focus';
import type { TimeClass } from '../types';

/** A week of chess in a few lines, each only when there is something to say. */
export interface Week {
  from: number;
  /** Midnight after its last day. */
  to: number;
  /** It isn't over yet. */
  current: boolean;
  games: number;
  won: number;
  drawn: number;
  lost: number;
  ratings: { timeClass: TimeClass; from: number; to: number }[];
  accuracy?: { value: number; before?: number };
  best?: { gameId: string; text: string };
  cost?: { text: string; gameId?: string };
}

const DAY = 86_400_000;
/** Too few games to look back on. */
const ENOUGH = 3;

/** This week once there is enough of it, else the last one with games in it from the four before. */
export function weekOf(i: { games: readonly OwnGame[]; rated: readonly RatedGame[]; summaries: readonly GameSummary[]; milestones: readonly Milestone[]; now: number }): Week | undefined {
  let from = weekStart(i.now);
  for (let k = 0; k < 5; k++) {
    // A week that includes a clock change isn't 7 × 24 hours.
    const to = weekStart(from + 7.5 * DAY);
    const w = one(i, from, to, k === 0);
    if (w && w.games >= ENOUGH) return w;
    from = weekStart(from - 3 * DAY);
  }
  return undefined;
}

function one(i: Parameters<typeof weekOf>[0], from: number, to: number, current: boolean): Week | undefined {
  const inWeek = (at: number) => at >= from && at < to;
  const games = i.games.filter((g) => inWeek(g.playedAt) && scoreOf(g) !== undefined);
  if (!games.length) return undefined;
  const score = (x: number) => games.filter((g) => scoreOf(g) === x).length;

  const ratings = [...new Set(i.rated.filter((r) => inWeek(r.at)).map((r) => r.timeClass))].flatMap((tc) => {
    const list = i.rated.filter((r) => r.timeClass === tc);
    const last = list.filter((r) => inWeek(r.at)).at(-1)!;
    const before = list.filter((r) => r.at < from).at(-1);
    return before ? [{ timeClass: tc, from: before.rating, to: last.rating }] : [];
  });

  const mine = i.summaries.filter((s) => s.myColor && inWeek(s.playedAt));
  const acc = (xs: readonly GameSummary[]) => {
    const a = xs.flatMap((s) => s.accuracy[s.myColor!] ?? []);
    return a.length >= ENOUGH ? a.reduce((x, y) => x + y, 0) / a.length : undefined;
  };
  const value = acc(mine);
  const earlier = acc(i.summaries.filter((s) => s.myColor && s.playedAt < from && s.playedAt >= from - 28 * DAY));

  const top = i.milestones.filter((m) => inWeek(m.at)).sort((a, b) => b.weight - a.weight || b.at - a.at)[0];
  const best = top ? { gameId: top.gameId, text: `${/^\d+$/.test(top.title) ? `${top.title} in ${CLASS_NAME[top.timeClass!]}` : top.title}. ${top.text}` } : undefined;

  return {
    from, to, current,
    games: games.length, won: score(1), drawn: score(0.5), lost: score(0),
    ratings,
    ...(value !== undefined ? { accuracy: { value, ...(earlier !== undefined ? { before: earlier } : {}) } } : {}),
    ...(best ? { best } : {}),
    ...costOf(mine),
  };
}

/** What lost the most points: won games let go, or one habit. */
function costOf(mine: readonly GameSummary[]): { cost?: Week['cost'] } {
  const thrown = mine.filter((s) => s.play && rangeOf(s.play, s.myColor!).high >= WON && scoreOf(s) !== 1);
  const by = new Map<TipId, { lost: number; gameId: string; most: number; games: Set<string> }>();
  for (const s of mine) {
    for (const x of s.slips ?? []) {
      if (x.color !== s.myColor || x.finer || !x.tip) continue;
      const t = by.get(x.tip) ?? { lost: 0, gameId: s.gameId, most: 0, games: new Set<string>() };
      t.lost += x.lost;
      t.games.add(s.gameId);
      if (x.lost > t.most) [t.most, t.gameId] = [x.lost, s.gameId];
      by.set(x.tip, t);
    }
  }
  const [tip, t] = [...by].sort((a, b) => b[1].lost - a[1].lost)[0] ?? [];
  if (thrown.length >= 2 && thrown.length >= (t?.lost ?? 0) / 100) {
    const last = [...thrown].sort((a, b) => b.playedAt - a.playedAt)[0]!;
    return { cost: { text: `${thrown.length} games you were winning weren’t won.`, gameId: last.gameId } };
  }
  return tip && t && t.games.size >= 2 ? { cost: { text: `${TIPS[tip]} It would have helped in ${t.games.size} games.`, gameId: t.gameId } } : {};
}
