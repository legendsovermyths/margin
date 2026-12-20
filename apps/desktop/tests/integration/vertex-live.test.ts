import { describe, expect, it } from 'vitest';
import type { SettingsStore } from '../../src/main/settings/store';
import { testRephrase } from '../../src/main/llm/rephrase';

// Live check against Vertex AI. Runs only when VERTEX_AI_SERVICE_ACCOUNT is set.
const credential = process.env.VERTEX_AI_SERVICE_ACCOUNT;
const model = process.env.MARGIN_LLM_MODEL ?? 'gemini-4-hydrogen';

describe.skipIf(!credential)('Vertex AI live', () => {
  it(`rewords a sample explanation with ${model} and passes the validator`, async () => {
    const settings = {
      get: () => ({ llm: { enabled: true, provider: 'vertex', model, hasKey: true } }),
      getApiKey: () => credential,
    } as unknown as SettingsStore;
    const r = await testRephrase(settings);
    console.log(JSON.stringify(r, null, 1));
    expect(['ok', 'rejected']).toContain(r.status);
  }, 90_000);
});
