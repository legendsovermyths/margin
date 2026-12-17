import type { RephraseRequest, RephraseResponse } from '@shared/ipc';
import { MOVE_CLASSES } from '@shared/types';
import type { ExplainFacts } from '@core/explain/facts';
import { validateExplanation } from '@core/explain/validate';
import type { SettingsStore } from '../settings/store';
import { gemini } from './gemini';
import { SYSTEM_PROMPT, userPrompt } from './prompt';
import type { LlmProvider } from './provider';

const PROVIDERS: Record<string, LlmProvider> = { gemini };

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
  const apiKey = settings.getApiKey();
  if (!apiKey) return { status: 'disabled' };
  const provider = PROVIDERS[s.llm.provider];
  if (!provider) return { status: 'error', message: `Unknown provider ${s.llm.provider}` };
  if (!looksLikeFacts(req.facts)) return { status: 'error', message: 'Malformed facts' };
  const facts = req.facts;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const raw = await provider.generateJson({
      system: SYSTEM_PROMPT,
      user: userPrompt(facts, req.template),
      model: s.llm.model,
      apiKey,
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
