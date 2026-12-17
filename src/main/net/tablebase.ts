import type { TablebaseCategory, TablebaseResult } from '@shared/types';
import { SerialQueue, politeGet } from './http';

// The public Lichess tablebase asks for one request at a time.
const queue = new SerialQueue(250);
const memo = new Map<string, TablebaseResult | null>();

const CATEGORY: Record<string, TablebaseCategory> = {
  win: 'win',
  'syzygy-win': 'win',
  'maybe-win': 'maybe-win',
  'cursed-win': 'cursed-win',
  draw: 'draw',
  'blessed-loss': 'blessed-loss',
  'maybe-loss': 'maybe-loss',
  'syzygy-loss': 'loss',
  loss: 'loss',
  unknown: 'unknown',
};

interface ApiResponse {
  category?: string;
  dtz?: number | null;
  dtm?: number | null;
  checkmate?: boolean;
  stalemate?: boolean;
  moves?: { uci: string }[];
}

export function pieceCount(fen: string): number {
  return (fen.split(' ')[0] ?? '').replace(/[^a-zA-Z]/g, '').length;
}

/** Probe the Lichess Syzygy API (≤ 7 pieces). Returns null when unavailable. */
export function probeTablebase(fen: string): Promise<TablebaseResult | null> {
  if (pieceCount(fen) > 7) return Promise.resolve(null);
  const key = fen.split(' ').slice(0, 4).join(' ');
  if (memo.has(key)) return Promise.resolve(memo.get(key)!);
  return queue.run(async () => {
    try {
      const res = await politeGet(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`, { retries: 1 });
      const body = (await res.json()) as ApiResponse;
      const result: TablebaseResult = {
        category: CATEGORY[body.category ?? 'unknown'] ?? 'unknown',
        dtz: body.dtz ?? null,
        dtm: body.dtm ?? null,
        checkmate: body.checkmate,
        stalemate: body.stalemate,
        bestMoveUci: body.moves?.[0]?.uci,
      };
      memo.set(key, result);
      return result;
    } catch (e) {
      console.warn('[tablebase] probe failed', (e as Error).message);
      return null;
    }
  });
}
