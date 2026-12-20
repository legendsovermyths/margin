import type { RephraseRequest, RephraseResponse } from '@shared/ipc';
import { MOVE_CLASSES } from '@margin/core/types';
import type { ExplainFacts } from '@margin/core/explain/facts';
import { validateExplanation } from '@margin/core/explain/validate';
import type { SettingsStore } from '../settings/store';
import { geminiApi, vertexGemini } from './gemini';
import { templateExplanation } from '@margin/core/explain/templates';
import { SYSTEM_PROMPT, userPrompt } from './prompt';
import type { LlmProvider } from './provider';

const PROVIDERS: Record<string, LlmProvider> = { vertex: vertexGemini, gemini: geminiApi };

function looksLikeFacts(f: Record<string, unknown>): f is Record<string, unknown> & ExplainFacts {
  return (
    typeof f.moveSan === 'string' &&
    typeof f.cls === 'string' &&
    (MOVE_CLASSES as readonly string[]).includes(f.cls) &&
    Array.isArray(f.bestLineSan) &&
    Array.isArray(f.replyLineSan) &&
    Array.isArray(f.motifsPlayed) &&
    Array.isArray(f.motifsMissed) &&
    Array.isArray(f.threats)
  );
}

/**
 * Ask the configured model to rephrase a template explanation, then validate
 * the result against the facts. Unvalidated text never leaves this function.
 */
export async function rephrase(req: RephraseRequest, settings: SettingsStore): Promise<RephraseResponse> {
  const s = settings.get();
  if (!s.llm.enabled) return { status: 'disabled' };
  const credential = settings.getApiKey();
  if (!credential) return { status: 'disabled' };
  const provider = PROVIDERS[s.llm.provider];
  if (!provider) return { status: 'error', message: `Unknown provider ${s.llm.provider}` };
  if (!looksLikeFacts(req.facts)) return { status: 'error', message: 'Malformed facts' };
  const facts = req.facts;

  const ctrl = new AbortController();
  // Reasoning models can take a while; explanations are fetched lazily, so be patient.
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const raw = await provider.generateJson({
      system: SYSTEM_PROMPT,
      user: userPrompt(facts, req.template),
      model: s.llm.model,
      credential,
      signal: ctrl.signal,
    });
    let text: unknown;
    try {
      text = (JSON.parse(raw) as { text?: unknown }).text;
    } catch {
      return { status: 'rejected', reason: 'not JSON' };
    }
    if (typeof text !== 'string') return { status: 'rejected', reason: 'missing text' };
    const verdict = validateExplanation(text, facts);
    if (!verdict.ok) return { status: 'rejected', reason: verdict.reason };
    return { status: 'ok', text: text.trim(), model: s.llm.model };
  } catch (e) {
    return { status: 'error', message: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

/** A fixed, real-looking fact set used by Settings → Test to check the model end to end. */
export const SAMPLE_FACTS: ExplainFacts = {
  ply: 30,
  moveNumber: 16,
  side: 'White',
  moveSan: 'Qg3',
  cls: 'blunder',
  evalBefore: '−0.2',
  evalAfter: '−2.6',
  lossPct: 24,
  bestSan: 'e5',
  bestEval: '−0.2',
  bestLineSan: ['e5', 'dxe5', 'fxe5'],
  replyLineSan: ['Nh5', 'Qg4', 'Nhxf4'],
  motifsPlayed: [],
  motifsMissed: [],
  threats: [],
  materialLost: 2,
  phase: 'middlegame',
};

/** Rephrase the sample with the current settings, ignoring the on/off switch. */
export async function testRephrase(settings: SettingsStore): Promise<RephraseResponse & { template?: string }> {
  const template = templateExplanation(SAMPLE_FACTS);
  const forced = {
    get: () => {
      const s = settings.get();
      return { ...s, llm: { ...s.llm, enabled: true } };
    },
    getApiKey: () => settings.getApiKey(),
  } as unknown as SettingsStore;
  const res = await rephrase({ facts: SAMPLE_FACTS as unknown as Record<string, unknown>, template }, forced);
  return { ...res, template };
}
