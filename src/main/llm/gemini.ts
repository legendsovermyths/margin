import type { LlmProvider } from './provider';
import { getAccessToken, parseServiceAccount } from './vertexAuth';

interface GenerateResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  error?: { message?: string };
}

const TEXT_SCHEMA = { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] };

function requestBody(system: string, user: string, schema: object = TEXT_SCHEMA, temperature = 0.2) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { temperature, responseMimeType: 'application/json', responseSchema: schema },
  };
}

async function readText(res: Response, who: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as GenerateResponse;
  if (!res.ok) throw new Error(body.error?.message ?? `${who} returned HTTP ${res.status}`);
  const parts = body.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('');
  if (!text) throw new Error(`${who} returned no text (${body.candidates?.[0]?.finishReason ?? 'unknown'})`);
  return text;
}

/** Gemini on Vertex AI, authenticated with a service account (same approach as Metis). */
export const vertexGemini: LlmProvider = {
  id: 'vertex',
  async generateJson({ system, user, model, credential, signal, schema, temperature }) {
    const sa = parseServiceAccount(credential);
    const token = await getAccessToken(sa, signal);
    const url = `https://aiplatform.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/locations/global/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(requestBody(system, user, schema, temperature)),
    });
    return readText(res, 'Vertex AI');
  },
};

/** Gemini Developer API, authenticated with an API key. */
export const geminiApi: LlmProvider = {
  id: 'gemini',
  async generateJson({ system, user, model, credential, signal, schema, temperature }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': credential },
      body: JSON.stringify(requestBody(system, user, schema, temperature)),
    });
    return readText(res, 'Gemini');
  },
};
