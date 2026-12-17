import type { CoachRequest, CoachResponse } from '@shared/ipc';
import { COACH_SCHEMA, PERSONAS, acceptCoachOutput, coachSystemPrompt, coachUserPrompt, type CoachFacts, type CoachPersona } from '@core/coach';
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
    for (const x of r.rejected) console.info(`[coach] rejected ${x.where}: ${x.reason}`);
    return { status: 'ok', persona, model: s.llm.model, story: r.story, storySource: r.storySource, moments: r.moments, rejected: r.rejected.length };
  } catch (e) {
    return { status: 'error', message: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}
