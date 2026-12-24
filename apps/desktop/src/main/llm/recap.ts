import type { RecapResponse } from '@shared/ipc';
import type { LlmProvider as ProviderId } from '@margin/core/types';
import { checkRecap } from '@margin/core/recap/check';
import { RECAP_SCHEMA, RECAP_SYSTEM, recapPrompt } from '@margin/core/recap/prompt';
import type { RecapFacts } from '@margin/core/recap/recap';
import type { SettingsStore } from '../settings/store';
import { geminiApi, vertexGemini } from './gemini';
import type { LlmProvider } from './provider';

const PROVIDERS: Record<ProviderId, LlmProvider> = { vertex: vertexGemini, gemini: geminiApi };
const TRIES = 2;

/**
 * Ask the model to word a recap, and check it against the facts. A rejected
 * text is sent back once with the reason. Unchecked text never leaves here.
 */
export async function writeRecap(facts: RecapFacts, settings: Pick<SettingsStore, 'get' | 'getApiKey'>, { force = false } = {}): Promise<RecapResponse> {
  const { llm } = settings.get();
  const credential = settings.getApiKey();
  if ((!llm.enabled && !force) || !credential) return { status: 'disabled' };

  const ctrl = new AbortController();
  // Reasoning models can take a while, and nothing waits for this.
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    let rejected: { text: string; reason: string } | undefined;
    for (let i = 0; i < TRIES; i++) {
      const raw = await PROVIDERS[llm.provider].generateJson({
        system: RECAP_SYSTEM,
        user: recapPrompt(facts, rejected),
        model: llm.model,
        credential,
        signal: ctrl.signal,
        schema: RECAP_SCHEMA,
        temperature: 0.7,
      });
      const text = readText(raw);
      const verdict = checkRecap(text, facts);
      if (verdict.ok) return { status: 'ok', text: text.trim(), model: llm.model };
      rejected = { text, reason: verdict.reason };
      console.info(`[recap] rejected: ${verdict.reason} | ${text}`);
    }
    return { status: 'rejected', reason: rejected!.reason };
  } catch (e) {
    return { status: 'error', message: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

function readText(raw: string): string {
  try {
    const { text } = JSON.parse(raw) as { text?: unknown };
    return typeof text === 'string' ? text : '';
  } catch {
    return '';
  }
}

/** Used by Settings → Check. */
const SAMPLE: RecapFacts = {
  white: 'you',
  black: 'your opponent',
  winner: 'w',
  end: 'resignation',
  opening: 'level',
  led: ['w'],
  turn: { phase: 'middlegame', slip: true, lost: 'knight', held: true },
};

export const testRecap = (settings: SettingsStore): Promise<RecapResponse> => writeRecap(SAMPLE, settings, { force: true });
