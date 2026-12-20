import { createSign } from 'node:crypto';

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const REFRESH_BEFORE_MS = 5 * 60_000;

/** Parse and check a Google service-account key file (JSON). Throws a readable error. */
export function parseServiceAccount(json: string): ServiceAccount {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('Not valid JSON. Use the service-account key file downloaded from Google Cloud.');
  }
  const sa = raw as Partial<ServiceAccount> & { type?: string };
  if (sa.type !== undefined && sa.type !== 'service_account') throw new Error('This JSON is not a service-account key.');
  if (!sa.project_id || !sa.client_email || !sa.private_key?.includes('PRIVATE KEY')) {
    throw new Error('The service-account JSON needs project_id, client_email and private_key.');
  }
  return { project_id: sa.project_id, client_email: sa.client_email, private_key: sa.private_key };
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** RS256-signed JWT assertion for the OAuth 2.0 JWT-bearer grant. */
export function signAssertion(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
}

// Cached by service account. Wall-clock expiry, so sleep doesn't keep a stale token alive.
const cache = new Map<string, { token: string; expiresAt: number }>();

export async function getAccessToken(sa: ServiceAccount, signal?: AbortSignal): Promise<string> {
  const hit = cache.get(sa.client_email);
  if (hit && Date.now() < hit.expiresAt) return hit.token;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signAssertion(sa) }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed: ${body.error_description ?? body.error ?? `HTTP ${res.status}`}`);
  cache.set(sa.client_email, { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 - REFRESH_BEFORE_MS });
  return body.access_token;
}

export function clearTokenCache(): void {
  cache.clear();
}
