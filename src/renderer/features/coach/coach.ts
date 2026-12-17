import type { EngineEval } from '@shared/types';
import { buildCoachFacts, validateMomentComment, validateStory, type CoachFacts } from '@core/coach';
import { phaseOf } from '@core/phase/divider';
import type {
  AccuracyOutput,
  ClassifyOutput,
  EngineOutput,
  ExplainOutput,
  KeyMomentsOutput,
  MaterialOutput,
  OpeningOutput,
  PhaseOutput,
  TimeOutput,
} from '@core/pipeline/passes';
import { db, type CoachRow } from '../../db/schema';

/** Build the coach's fact sheet from a reviewed game's stored analysis, or undefined if incomplete. */
export async function coachFactsFor(gameId: string): Promise<CoachFacts | undefined> {
  const game = await db.games.get(gameId);
  if (!game) return undefined;
  const [plies, rows] = await Promise.all([db.plies.where('gameId').equals(gameId).sortBy('index'), db.annotations.where('gameId').equals(gameId).toArray()]);
  const a = Object.fromEntries(rows.map((r) => [r.passId, r.data])) as Record<string, unknown>;
  const engine = a.engine as EngineOutput | undefined;
  const classify = a.classify as ClassifyOutput | undefined;
  const explain = a.explain as ExplainOutput | undefined;
  const km = a.keyMoments as KeyMomentsOutput | undefined;
  const phase = a.phase as PhaseOutput | undefined;
  if (!engine || !classify || !explain || !km || !phase || !plies.length) return undefined;
  const opening = a.opening as OpeningOutput | undefined;
  const acc = a.accuracy as AccuracyOutput | undefined;
  return buildCoachFacts({
    game,
    plies,
    evals: engine.evals as (EngineEval | undefined)[],
    classes: classify.moves,
    facts: explain.facts,
    texts: explain.text,
    moments: km.moments,
    accuracy: acc ? { white: acc.white, black: acc.black } : undefined,
    opening: opening?.opening ? { name: opening.opening.name, lastBookPly: opening.lastBookPly } : undefined,
    phases: plies.map((_, i) => phaseOf(i, phase)),
    time: a.time as TimeOutput | undefined,
    material: a.material as MaterialOutput | undefined,
  });
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const inflight = new Map<string, Promise<void>>();

/**
 * Make sure the game has a coach story for the current persona and model.
 * Runs at most once at a time per game; does nothing when the coach is off.
 * The renderer re-validates what main returns before storing it.
 */
export function ensureCoach(gameId: string): Promise<void> {
  const running = inflight.get(gameId);
  if (running) return running;
  const job = (async () => {
    const s = await window.margin.settings.get();
    if (!s.llm.enabled || !s.llm.hasKey || s.coachPersona === 'off') return;
    const facts = await coachFactsFor(gameId);
    if (!facts) return;
    const stamp = hash(JSON.stringify(facts)) + `|${s.coachPersona}|${s.llm.model}`;
    const existing = await db.coach.get(gameId);
    if (existing?.stamp === stamp) return;
    const res = await window.margin.llm.coach({ facts: facts as unknown as Record<string, unknown> });
    if (res.status !== 'ok') {
      if (res.status === 'error') console.warn(`[coach] ${res.message}`);
      return;
    }
    const story = validateStory(res.story, facts);
    const moments: CoachRow['moments'] = {};
    for (const [ply, c] of Object.entries(res.moments)) {
      if (validateMomentComment({ ply: Number(ply), text: c.text, principle: c.principle }, facts).ok) moments[Number(ply)] = c;
    }
    if (story.rejected.length) return;
    await db.coach.put({
      gameId,
      stamp,
      persona: res.persona,
      model: res.model,
      story: story.kept,
      storySource: res.storySource,
      moments,
      createdAt: Date.now(),
    });
  })()
    .catch((e) => console.warn('[coach]', e))
    .finally(() => inflight.delete(gameId));
  inflight.set(gameId, job);
  return job;
}
