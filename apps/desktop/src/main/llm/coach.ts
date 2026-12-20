import type { CoachBubblesRequest, CoachBubblesResponse, CoachRequest, CoachResponse } from '@shared/ipc';
import { BUBBLE_SCHEMA, bubbleSystemPrompt, bubbleUserPrompt, COACH_SCHEMA, PERSONAS, acceptCoachOutput, coachSystemPrompt, coachUserPrompt, type CoachFacts, type CoachPersona } from '@margin/core/coach';
import type { ExplainFacts } from '@margin/core/explain/facts';
import { validateBubble } from '@margin/core/explain/validate';
import type { SettingsStore } from '../settings/store';
import { geminiApi, vertexGemini } from './gemini';
import type { LlmProvider } from './provider';

const PROVIDERS: Record<string, LlmProvider> = { vertex: vertexGemini, gemini: geminiApi };

function looksLikeCoachFacts(f: Record<string, unknown>): f is Record<string, unknown> & CoachFacts {
  return (
    typeof f.result === 'string' &&
    Array.isArray(f.moments) &&
    Array.isArray(f.principles) &&
    !!f.white &&
    !!f.black &&
    (f.moments as unknown[]).every((m) => !!m && typeof (m as { ply?: unknown }).ply === 'number' && !!(m as { facts?: unknown }).facts)
  );
}

/**
 * Ask the model for a game story and key-moment comments in the chosen
 * persona, then validate every sentence against the facts (see
 * core/coach/validate.ts). Only validated text, or the fact template, leaves
 * this function.
 */
export async function coach(req: CoachRequest, settings: SettingsStore): Promise<CoachResponse> {
  const s = settings.get();
  const persona = s.coachPersona;
  if (!s.llm.enabled || persona === 'off' || !(persona in PERSONAS)) return { status: 'disabled' };
  const credential = settings.getApiKey();
  if (!credential) return { status: 'disabled' };
  const provider = PROVIDERS[s.llm.provider];
  if (!provider) return { status: 'error', message: `Unknown provider ${s.llm.provider}` };
  if (!looksLikeCoachFacts(req.facts)) return { status: 'error', message: 'Malformed facts' };
  const facts = req.facts;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120_000);
  try {
    const raw = await provider.generateJson({
      system: coachSystemPrompt(persona as CoachPersona),
      user: coachUserPrompt(facts),
      model: s.llm.model,
      credential,
      signal: ctrl.signal,
      schema: COACH_SCHEMA,
      temperature: 0.5,
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
    const r = acceptCoachOutput(parsed, facts);
    for (const x of r.rejected) console.info(`[coach] rejected ${x.where}: ${x.reason} | ${x.text}`);
    return { status: 'ok', persona, model: s.llm.model, story: r.story, storySource: r.storySource, moments: r.moments, rejected: r.rejected.length };
  } catch (e) {
    return { status: 'error', message: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

function looksLikeMoveFacts(f: Record<string, unknown>): f is Record<string, unknown> & ExplainFacts {
  return typeof f.moveSan === 'string' && typeof f.cls === 'string' && Array.isArray(f.bestLineSan) && Array.isArray(f.replyLineSan) && Array.isArray(f.motifsPlayed) && Array.isArray(f.threats);
}

/**
 * Reword every move's bubble sentence in the coach's voice, in one request.
 * Each rewrite is validated against its own move's facts and perspective;
 * rejected ones are left out, so the app keeps the template sentence.
 */
export async function coachBubbles(req: CoachBubblesRequest, settings: SettingsStore): Promise<CoachBubblesResponse> {
  const s = settings.get();
  const persona = s.coachPersona;
  if (!s.llm.enabled || persona === 'off' || !(persona in PERSONAS)) return { status: 'disabled' };
  const credential = settings.getApiKey();
  if (!credential) return { status: 'disabled' };
  const provider = PROVIDERS[s.llm.provider];
  if (!provider) return { status: 'error', message: `Unknown provider ${s.llm.provider}` };
  const items = req.items.filter((i) => looksLikeMoveFacts(i.facts));
  if (!items.length) return { status: 'ok', bubbles: {}, rejected: 0 };
  const byPly = new Map(items.map((i) => [i.ply, i]));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const raw = await provider.generateJson({
      system: bubbleSystemPrompt(persona as CoachPersona),
      user: bubbleUserPrompt(items),
      model: s.llm.model,
      credential,
      signal: ctrl.signal,
      schema: BUBBLE_SCHEMA,
      temperature: 0.5,
    });
    let parsed: { bubbles?: unknown } = {};
    try {
      parsed = JSON.parse(raw) as { bubbles?: unknown };
    } catch {
      return { status: 'error', message: 'not JSON' };
    }
    const out: Record<number, string> = {};
    let rejected = 0;
    for (const b of Array.isArray(parsed.bubbles) ? parsed.bubbles : []) {
      const ply = (b as { ply?: unknown }).ply;
      const text = (b as { text?: unknown }).text;
      const item = typeof ply === 'number' ? byPly.get(ply) : undefined;
      if (!item || typeof text !== 'string' || out[ply as number]) continue;
      const v = validateBubble(text, item.facts as unknown as ExplainFacts, item.perspective);
      if (v.ok) out[item.ply] = text.trim();
      else {
        rejected++;
        console.info(`[coach] bubble ${item.ply} rejected: ${v.reason}`);
      }
    }
    return { status: 'ok', bubbles: out, rejected };
  } catch (e) {
    return { status: 'error', message: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}
