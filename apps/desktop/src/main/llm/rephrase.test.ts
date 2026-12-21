import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExplainFacts } from '@margin/core/explain/facts';
import type { SettingsStore } from '../settings/store';
import { rephrase } from './rephrase';

const facts: ExplainFacts = {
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
  bestLineSan: ['e5', 'dxe5'],
  replyLineSan: ['Nh5', 'Qg4'],
  motifsPlayed: [],
  motifsMissed: [],
  threats: [],
  lineLoss: { net: 1, lineSan: ['Nh5', 'Qg4'] },
  phase: 'middlegame',
};
const template = 'Qg3 is a blunder. After this, Nh5 Qg4 wins a pawn. Better was e5.';

function settings(enabled = true, key: string | null = 'k'): SettingsStore {
  return {
    get: () => ({ llm: { enabled, provider: 'gemini', model: 'gemini-test', hasKey: !!key } }),
    getApiKey: () => key,
  } as unknown as SettingsStore;
}

function mockModel(text: string) {
  const body = { candidates: [{ content: { parts: [{ text: JSON.stringify({ text }) }] } }] };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));
}

afterEach(() => vi.unstubAllGlobals());

describe('LLM rephrasing gate', () => {
  it('is disabled without opt-in or key', async () => {
    expect(await rephrase({ facts: facts as never, template }, settings(false))).toEqual({ status: 'disabled' });
    expect(await rephrase({ facts: facts as never, template }, settings(true, null))).toEqual({ status: 'disabled' });
  });
  it('returns grounded text', async () => {
    mockModel('Blunder: after Qg3, Nh5 Qg4 wins a pawn, and e5 was the move.');
    const r = await rephrase({ facts: facts as never, template }, settings());
    expect(r).toMatchObject({ status: 'ok', model: 'gemini-test' });
    // An error explained only by its evaluation teaches nothing, even if every number is right.
    mockModel('Blunder: Qg3 drops the evaluation from −0.2 to −2.6, and e5 (−0.2) was the move.');
    expect((await rephrase({ facts: facts as never, template }, settings())).status).toBe('rejected');
  });
  it('rejects invented content instead of passing it on', async () => {
    mockModel('Blunder. Qg3 walks into a deadly pin after Nf5, losing the queen on g3.');
    const r = await rephrase({ facts: facts as never, template }, settings());
    expect(r.status).toBe('rejected');
  });
  it('rejects non-JSON and reports API errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'nope' }] } }] }))));
    expect((await rephrase({ facts: facts as never, template }, settings())).status).toBe('rejected');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 })));
    expect(await rephrase({ facts: facts as never, template }, settings())).toEqual({ status: 'error', message: 'API key not valid' });
  });
  it('refuses malformed facts', async () => {
    expect((await rephrase({ facts: { moveSan: 'e4' }, template }, settings())).status).toBe('error');
  });
});
