import type { EngineEval } from '@margin/core/types';
import { buildCoachFacts, validateMomentComment, validateStory, type CoachFacts, type CoachPersona } from '@margin/core/coach';
import { composeBubble, explainTexts, type Perspective } from '@margin/core/explain/bubble';
import { validateBubble } from '@margin/core/explain/validate';
import { phaseOf } from '@margin/core/phase/divider';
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
} from '@margin/core/pipeline/passes';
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
    texts: explainTexts(explain.facts, opening?.lastBookPly),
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
 * Reword every move's bubble in the coach's voice (one request per game) and
 * store the rewrites that pass the bubble checker again here. Key moments are
 * skipped: the coach's own comment already speaks for them.
 */
async function ensureBubbles(gameId: string, persona: CoachPersona, coachFacts: CoachFacts): Promise<void> {
  const game = await db.games.get(gameId);
  const [plies, explainRow, openingRow] = await Promise.all([
    db.plies.where('gameId').equals(gameId).sortBy('index'),
    db.annotations.get([gameId, 'explain']),
    db.annotations.get([gameId, 'opening']),
  ]);
  const explain = explainRow?.data as ExplainOutput | undefined;
  if (!game || !explain) return;
  const lastBook = (openingRow?.data as OpeningOutput | undefined)?.lastBookPly;
  const keyPlies = new Set(coachFacts.moments.map((m) => m.ply));
  const persp = (c: 'w' | 'b'): Perspective => (!game.myColor ? 'neutral' : c === game.myColor ? 'you' : 'opponent');
  const items = explain.facts
    .map((f, k) => ({ f, k, p: plies[k] }))
    .filter(({ f, k, p }) => !!p && !keyPlies.has(k) && f.cls !== 'forced' && k !== lastBook)
    .map(({ f, k, p }) => ({
      ply: k,
      perspective: persp(p!.color),
      sentence: composeBubble(f, { perspective: persp(p!.color), persona }).sentence,
      facts: f as unknown as Record<string, unknown>,
    }));
  if (!items.length) return;
  const res = await window.margin.llm.coachBubbles({ items });
  if (res.status !== 'ok') {
    if (res.status === 'error') console.warn(`[coach] bubbles: ${res.message}`);
    return;
  }
  const bubbles: Record<number, string> = {};
  for (const [ply, text] of Object.entries(res.bubbles)) {
    const k = Number(ply);
    const f = explain.facts[k];
    const p = plies[k];
    if (f && p && validateBubble(text, f, persp(p.color)).ok) bubbles[k] = text;
  }
  await db.coach.update(gameId, { bubbles });
}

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
    if (existing?.stamp === stamp) {
      if (!existing.bubbles) await ensureBubbles(gameId, s.coachPersona, facts);
      return;
    }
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
    await ensureBubbles(gameId, s.coachPersona, facts);
  })()
    .catch((e) => console.warn('[coach]', e))
    .finally(() => inflight.delete(gameId));
  inflight.set(gameId, job);
  return job;
}
