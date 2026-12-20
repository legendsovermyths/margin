import { createVerify, generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { vertexGemini } from './gemini';
import { clearTokenCache, parseServiceAccount, signAssertion } from './vertexAuth';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const sa = {
  type: 'service_account',
  project_id: 'test-project',
  client_email: 'bot@test-project.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};

afterEach(() => {
  vi.unstubAllGlobals();
  clearTokenCache();
});

describe('Vertex AI service-account auth', () => {
  it('validates service-account JSON', () => {
    expect(parseServiceAccount(JSON.stringify(sa)).project_id).toBe('test-project');
    expect(() => parseServiceAccount('nope')).toThrow(/valid JSON/);
    expect(() => parseServiceAccount(JSON.stringify({ type: 'authorized_user' }))).toThrow(/not a service-account/);
    expect(() => parseServiceAccount(JSON.stringify({ project_id: 'x' }))).toThrow(/needs project_id/);
  });

  it('signs an RS256 JWT-bearer assertion', () => {
    const jwt = signAssertion(parseServiceAccount(JSON.stringify(sa)), 1_000);
    const [h, c, sig] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(c!, 'base64url').toString())).toEqual({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_000,
      exp: 4_600,
    });
    const v = createVerify('RSA-SHA256');
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig!, 'base64url'))).toBe(true);
  });

  it('gets a token once and calls the Vertex generateContent endpoint for the model', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        if (url.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"text":"ok"}' }] } }] }));
      }),
    );
    const args = { system: 's', user: 'u', model: 'gemini-4-hydrogen', credential: JSON.stringify(sa) };
    expect(await vertexGemini.generateJson(args)).toBe('{"text":"ok"}');
    expect(await vertexGemini.generateJson(args)).toBe('{"text":"ok"}');
    const tokenCalls = calls.filter((c) => c.url.includes('oauth2'));
    expect(tokenCalls).toHaveLength(1);
    expect(String(tokenCalls[0]!.init.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    const gen = calls.find((c) => c.url.includes('aiplatform'))!;
    expect(gen.url).toBe(
      'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/google/models/gemini-4-hydrogen:generateContent',
    );
    expect((gen.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('surfaces sign-in errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }), { status: 400 })));
    await expect(vertexGemini.generateJson({ system: 's', user: 'u', model: 'm', credential: JSON.stringify(sa) })).rejects.toThrow(/Invalid JWT Signature/);
  });
});
