import { existsSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import type { WebContents } from 'electron';
import type { LiveEvent } from '@shared/ipc';
import { LiveEngines } from '../../src/main/engine/live';
import { legalMoveFromUci, positionFromFen } from '@margin/core/chess/position';

const BIN = '/opt/homebrew/bin/stockfish';

describe.skipIf(!existsSync(BIN))('live engines', () => {
  const engines = new LiveEngines(() => BIN);
  afterAll(() => engines.shutdown());
  const events: LiveEvent[] = [];
  const target = { isDestroyed: () => false, send: (_c: string, e: LiveEvent) => events.push(e) } as unknown as WebContents;
  const waitFor = async (pred: () => boolean, ms = 15_000) => {
    const t0 = Date.now();
    while (!pred()) {
      if (Date.now() - t0 > ms) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  it('streams deepening multi-line analysis and switches positions cleanly', async () => {
    await engines.start({ id: 'a', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', multipv: 3 }, target);
    await waitFor(() => events.some((e) => e.id === 'a' && e.depth >= 14));
    const a = [...events].reverse().find((e) => e.id === 'a')!;
    expect(a.lines).toHaveLength(3);
    // Replace with a mate-in-one position; events for 'a' must stop.
    await engines.start({ id: 'b', fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', multipv: 2 }, target);
    const countA = events.filter((e) => e.id === 'a').length;
    await waitFor(() => events.some((e) => e.id === 'b' && e.lines[0]?.mateWhite === 1));
    expect(events.filter((e) => e.id === 'a').length).toBe(countA);
    await engines.stopLive();
  }, 30_000);

  it('caps depth when asked and reports terminal positions', async () => {
    await engines.start({ id: 'c', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', multipv: 1, maxDepth: 10 }, target);
    await waitFor(() => events.some((e) => e.id === 'c' && e.done));
    await engines.start({ id: 'd', fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', multipv: 1 }, target);
    await waitFor(() => events.some((e) => e.id === 'd'));
    expect(events.find((e) => e.id === 'd')).toMatchObject({ terminal: 'checkmate', done: true });
  }, 30_000);

  it('plays legal moves at a limited strength', async () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const uci = await engines.play({ fen, elo: 1500, movetimeMs: 200 });
    expect(uci && legalMoveFromUci(positionFromFen(fen), uci)).toBeTruthy();
  }, 20_000);
});
