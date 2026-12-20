let userAgent = 'Margin/0.1 (personal chess analyser)';

/** Identify the app to the public APIs, e.g. `Margin/0.2 (personal chess analyser; Electron)`. */
export function setUserAgent(ua: string): void {
  userAgent = ua;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * GET with a user agent, timeout and polite retry on 429/5xx.
 * Returns the raw Response for 2xx and 304; throws HttpError otherwise.
 */
export async function politeGet(
  url: string,
  init: { headers?: Record<string, string>; timeoutMs?: number; retries?: number } = {},
): Promise<Response> {
  const retries = init.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json', ...init.headers },
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw new HttpError(0, `Network error: ${(e as Error).message}`);
    }
    clearTimeout(timer);
    if (res.ok || res.status === 304) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * (attempt + 1) ** 2);
      continue;
    }
    throw new HttpError(res.status, `HTTP ${res.status} for ${url}`);
  }
}

/** Serialises async tasks (one at a time) with an optional minimum gap between starts. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private lastStart = 0;

  constructor(private readonly minGapMs = 0) {}

  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.tail.then(async () => {
      const wait = this.lastStart + this.minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastStart = Date.now();
      return task();
    });
    this.tail = next.catch(() => undefined);
    return next;
  }
}
