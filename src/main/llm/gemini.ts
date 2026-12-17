import type { LlmProvider } from './provider';

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  error?: { message?: string };
}

export const gemini: LlmProvider = {
  id: 'gemini',
  async generateJson({ system, user, model, apiKey, signal }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 400,
          responseMimeType: 'application/json',
          responseSchema: { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] },
        },
      }),
    });
    const body = (await res.json().catch(() => ({}))) as GeminiResponse;
    if (!res.ok) throw new Error(body.error?.message ?? `Gemini returned HTTP ${res.status}`);
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new Error(`Gemini returned no text (${body.candidates?.[0]?.finishReason ?? 'unknown'})`);
    return text;
  },
};
