import type { Classification } from '../classify/classify';
import type { EngineEval, Game, Ply } from '../types';

/**
 * "This looks wrong": a move whose review you don't believe, with everything
 * needed to look into it. Kept on the device, and in your account when signed in.
 */
export interface Report {
  at: number;
  gameId: string;
  /** Link to the game, when it has one. */
  url?: string;
  ply: number;
  fenBefore: string;
  san: string;
  uci: string;
  /** What Margin said. */
  text: string;
  cls: string;
  group?: string;
  /** What was wrong with it, in your words. */
  note?: string;
  /** The depth setting the game was reviewed at. */
  preset?: string;
  level: string;
  evals: { before?: string; after?: string };
}

const line = (e: EngineEval | undefined) => {
  const l = e?.lines[0];
  return l && `${l.mateWhite !== undefined ? `#${l.mateWhite}` : ((l.cpWhite ?? 0) / 100).toFixed(2)} ${l.pvUci.slice(0, 10).join(' ')}`;
};

export function buildReport(i: { game: Game; ply: Ply; index: number; text: string; classification: Classification; before?: EngineEval; after?: EngineEval; level: string | number; note?: string; now?: number }): Report {
  return {
    at: i.now ?? Date.now(),
    gameId: i.game.id,
    ...(i.game.url ? { url: i.game.url } : {}),
    ply: i.index,
    fenBefore: i.ply.fenBefore,
    san: i.ply.san,
    uci: i.ply.uci,
    text: i.text,
    cls: i.classification.cls,
    ...(i.classification.group ? { group: i.classification.group } : {}),
    ...(i.note?.trim() ? { note: i.note.trim() } : {}),
    ...(i.game.analysedWith ? { preset: i.game.analysedWith } : {}),
    level: String(i.level),
    evals: { ...(line(i.before) ? { before: line(i.before) } : {}), ...(line(i.after) ? { after: line(i.after) } : {}) },
  };
}

export const reportId = (r: Pick<Report, 'gameId' | 'ply'>): string => `${r.gameId}:${r.ply}`;

/** One report per move: a second one replaces the first. */
export function addReport(reports: readonly Report[], r: Report): Report[] {
  return [...reports.filter((x) => reportId(x) !== reportId(r)), r];
}

export const REPORTS_KEY = 'review.reports';
