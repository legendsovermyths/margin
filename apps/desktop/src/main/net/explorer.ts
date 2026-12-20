import type { ExplorerRequest, ExplorerResponse, ExplorerResult } from '@shared/ipc';
import { HttpError, SerialQueue, politeGet } from './http';

const queue = new SerialQueue(120);
const memo = new Map<string, ExplorerResult>();

interface ApiGame {
  id: string;
  winner?: 'white' | 'black' | null;
  white: { name: string; rating?: number };
  black: { name: string; rating?: number };
  year?: number;
  uci: string;
}
interface ApiResult {
  white: number;
  draws: number;
  black: number;
  moves: { uci: string; san: string; white: number; draws: number; black: number; averageRating?: number; opening?: { eco: string; name: string } | null }[];
  topGames?: ApiGame[];
  opening?: { eco: string; name: string } | null;
}

/**
 * Lichess opening explorer. The masters database is public; the Lichess-players
 * database needs a personal API token.
 */
export function queryExplorer(req: ExplorerRequest, token: string | null): Promise<ExplorerResponse> {
  if (req.db === 'lichess' && !token) return Promise.resolve({ status: 'needs-token' });
  const params = new URLSearchParams({ fen: req.fen, moves: '12', topGames: '5' });
  if (req.db === 'lichess') {
    params.set('variant', 'standard');
    params.set('speeds', (req.speeds ?? ['blitz', 'rapid', 'classical']).join(','));
    params.set('ratings', (req.ratings ?? [1600, 1800, 2000, 2200, 2500]).join(','));
    params.set('recentGames', '0');
  }
  const url = `https://explorer.lichess.ovh/${req.db}?${params}`;
  const hit = memo.get(url);
  if (hit) return Promise.resolve({ status: 'ok', result: hit });
  return queue.run(async () => {
    try {
      const res = await politeGet(url, { headers: token && req.db === 'lichess' ? { Authorization: `Bearer ${token}` } : {}, retries: 1 });
      const body = (await res.json()) as ApiResult;
      const result: ExplorerResult = {
        white: body.white,
        draws: body.draws,
        black: body.black,
        moves: body.moves.map((m) => ({ ...m, opening: m.opening ?? undefined })),
        topGames: (body.topGames ?? []).map((g) => ({
          id: g.id,
          white: g.white.name,
          black: g.black.name,
          whiteRating: g.white.rating,
          blackRating: g.black.rating,
          year: g.year,
          winner: g.winner ?? null,
          uci: g.uci,
        })),
        opening: body.opening ?? undefined,
      };
      memo.set(url, result);
      return { status: 'ok', result };
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) return { status: 'needs-token' };
      return { status: 'error', message: (e as Error).message };
    }
  });
}
