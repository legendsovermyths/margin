import { TIPS, tipFor } from '@margin/core/explain/tips';
import type { Phase } from '@margin/core/phase/divider';
import type { AccuracyOutput, GameSummary } from '@margin/core/pipeline/passes';
import { checkTelling, toTelling, type ModelTelling } from '@margin/core/story/check';
import { storyOf, type Story } from '@margin/core/story/story';
import { chapterRows, storyRequest, storyRows, storyStamp, tellStory, type ChapterRow, type StoryRequest, type StoryRow, type Telling } from '@margin/core/story/tell';
import type { Game } from '@margin/core/types';
import type { RecapRow } from '../db/rows';
import type { StartInput } from './start';

/** How a reviewed game went, ready to show. */
export interface Told extends Telling {
  chapters: ChapterRow[];
  rows: StoryRow[];
  /** One thing to do next time, for the player's own game. */
  tip?: string;
  story: Story;
  /** The story as the model is sent it. */
  request: StoryRequest;
  stamp: string;
  /** The words are still Margin's own, and nobody has been asked for better ones. */
  unasked: boolean;
}

/** The game's story, in the model's words when they were written from these very facts. */
export function toldOf(d: Pick<StartInput, 'game' | 'plies' | 'winsWhite' | 'classify' | 'explain'>, row?: RecapRow, takeaway?: string): Told | undefined {
  if (!d.classify || !d.explain || d.winsWhite.some((w) => w === undefined)) return undefined;
  const { facts } = d.explain;
  const story = storyOf({ game: d.game, plies: d.plies, winsWhite: d.winsWhite as readonly number[], moves: d.classify.moves, facts });
  if (!story) return undefined;
  const stamp = storyStamp(story);
  const mine = row?.stamp === stamp && row.headline ? row : undefined;
  const tip = tipOf(story, facts, d.plies, takeaway);
  return {
    ...(mine ? { headline: mine.headline!, text: mine.text } : tellStory(story)),
    chapters: chapterRows(story),
    rows: storyRows(story),
    ...(tip ? { tip } : {}),
    story,
    request: storyRequest(story),
    stamp,
    unasked: !mine,
  };
}

/** Giving up a good position comes first; then the habit behind the mistakes; then the one behind a slow slide. */
function tipOf(s: Story, facts: readonly Parameters<typeof tipFor>[0][], plies: StartInput['plies'], takeaway?: string): string | undefined {
  if (!s.mine) return undefined;
  if (s.result === 'loss' && s.end === 'resignation' && s.final >= 65) return 'Before you resign, look at every check and every capture once more.';
  if (takeaway) return takeaway;
  const c = s.costly === undefined ? undefined : s.chapters[s.costly];
  if (!c) return undefined;
  for (let i = c.from; i < c.to; i++) {
    const tip = plies[i]!.color === s.side ? tipFor(facts[i]!, facts[i]!.group === 'finer') : undefined;
    if (tip) return TIPS[tip];
  }
  return undefined;
}

/** Games asked about while the app runs, so an answer that didn't come isn't asked for on every visit. */
const asked = new Set<string>();

/**
 * Have the model tell the game, and check what it says against the story. A
 * refused text is asked for once more with the reason; after that Margin's own
 * wording is kept for good. Undefined when nobody answered (offline, over the
 * daily limit, or a server that doesn't know stories yet): it is asked for
 * again the next time the app runs.
 */
export async function askForTelling(gameId: string, t: Told, summarise: (r: StoryRequest) => Promise<ModelTelling & { model: string }>): Promise<RecapRow | undefined> {
  const key = `${gameId}|${t.stamp}`;
  if (asked.has(key)) return undefined;
  asked.add(key);
  let retry: string | undefined;
  try {
    for (let i = 0; i < 2; i++) {
      const m = await summarise({ ...t.request, ...(retry ? { retry } : {}) });
      const verdict = checkTelling(m, t.story);
      if (verdict.ok) return { gameId, stamp: t.stamp, model: m.model, ...toTelling(m), createdAt: Date.now() };
      retry = verdict.reason;
    }
    return { gameId, stamp: t.stamp, model: 'margin', ...tellStory(t.story), createdAt: Date.now() };
  } catch {
    return undefined;
  }
}

export interface PhaseAccuracy {
  phase: Phase;
  value: number;
  /** The player's own average over their recent games of the same speed. */
  usual?: number;
}

const RECENT = 20;
const ENOUGH = 5;

/** The player's accuracy in each phase this game reached, beside their own average there. */
export function phasesOf(game: Pick<Game, 'id' | 'myColor' | 'timeClass' | 'playedAt'>, accuracy: AccuracyOutput | undefined, summaries: readonly GameSummary[]): PhaseAccuracy[] {
  const me = game.myColor;
  if (!me || !accuracy) return [];
  const before = summaries
    .filter((s) => s.myColor && s.gameId !== game.id && s.timeClass === game.timeClass && (!game.playedAt || s.playedAt < game.playedAt))
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, RECENT);
  return (['opening', 'middlegame', 'endgame'] as const).flatMap((phase) => {
    const value = accuracy.byPhase[phase][me];
    if (value === undefined) return [];
    const past = before.map((s) => s.accuracyByPhase[phase]?.[s.myColor!]).filter((x): x is number => x !== undefined);
    return [{ phase, value, ...(past.length >= ENOUGH ? { usual: past.reduce((a, b) => a + b, 0) / past.length } : {}) }];
  });
}
