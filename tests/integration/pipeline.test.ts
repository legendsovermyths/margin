import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineEval } from '@shared/types';
import { UciProcess } from '../../src/main/engine/process';
import { buildGame, parsePgnGames } from '@core/chess/pgn';
import { PassRegistry } from '@core/pipeline/registry';
import { runPipeline } from '@core/pipeline/runner';
import { corePasses, type AccuracyOutput, type ClassifyOutput, type ExplainOutput, type KeyMomentsOutput } from '@core/pipeline/passes';
import type { AnnotationStore, PassServices, StoredPassOutput } from '@core/pipeline/types';
import { terminalEval } from '@core/uci/terminal';
import { validateExplanation } from '@core/explain/validate';

const BIN = process.env.STOCKFISH_PATH ?? '/opt/homebrew/bin/stockfish';
const hasEngine = existsSync(BIN);

describe.skipIf(!hasEngine)('full pipeline with Stockfish', () => {
  // Mirrors the app's EngineService: single-threaded workers, hash cleared per position.
  const pool = Array.from({ length: 6 }, () => new UciProcess(BIN));
  const proc = pool[0]!;
  const meta = () => ({ engine: 'stockfish', version: proc.id.version });
  const searchOn = async (w: UciProcess, fen: string, nodes: number) => {
    await w.newGame();
    return w.search(fen, { nodes }, 3, meta());
  };
  beforeAll(async () => {
    for (const w of pool) {
      await w.start();
      await w.setOptions({ Threads: 1, Hash: 32, MultiPV: 3, UCI_ShowWDL: 'true' });
    }
  });
  afterAll(() => pool.forEach((w) => w.quit()));

  it('evaluations are reproducible', async () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const a = await searchOn(pool[1]!, fen, 120_000);
    await searchOn(pool[1]!, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 50_000);
    const b = await searchOn(pool[2]!, fen, 120_000);
    expect(b.lines).toEqual(a.lines);
    expect(a.lines[0]).toMatchObject({ mateWhite: 1, pvUci: ['h5f7'] });
  });

  it('mate in one is reported as mate', async () => {
    const ev = await searchOn(proc, '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 50_000);
    expect(ev.lines[0]).toMatchObject({ mateWhite: 1, pvUci: ['a1a8'] });
    expect(ev.lines.length).toBe(3);
  });

  it('analyses a real chess.com game end to end', async () => {
    const fixture = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/chesscom-game.json'), 'utf8'));
    const [parsed] = parsePgnGames(fixture.pgn);
    const { game, plies } = buildGame(parsed!, { source: 'chesscom', pgn: fixture.pgn });
    const store = new Map<string, StoredPassOutput>();
    const annotations: AnnotationStore = {
      load: async (g, p) => store.get(`${g}/${p}`),
      save: async (g, p, _v, stamp, data) => void store.set(`${g}/${p}`, { stamp, data }),
    };
    const services: PassServices = {
      settings: { preset: 'fast', limits: { nodes: 150_000 }, multipv: 3, thresholdScale: 1 },
      probeTablebase: async () => null,
      async evaluate(positions, onEach) {
        const out: EngineEval[] = new Array(positions.length);
        let next = 0;
        await Promise.all(
          pool.map(async (w) => {
            for (let i = next++; i < positions.length; i = next++) {
              const fen = positions[i]!.fen;
              const ev = terminalEval(fen) ?? (await searchOn(w, fen, 150_000));
              out[i] = ev;
              onEach?.(i, ev);
            }
          }),
        );
        return out;
      },
    };
    const registry = new PassRegistry().register(...corePasses);
    const t0 = Date.now();
    const res = await runPipeline(registry, annotations, game, plies, services);
    const ms = Date.now() - t0;
    const acc = res.outputs.accuracy as AccuracyOutput;
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const km = res.outputs.keyMoments as KeyMomentsOutput;
    console.log(
      `plies=${plies.length} time=${ms}ms accuracy w=${acc.white?.toFixed(1)} b=${acc.black?.toFixed(1)} (chess.com: ${fixture.accuracies.white}/${fixture.accuracies.black})`,
    );
    console.log('counts', JSON.stringify(acc.counts));
    console.log('moments', km.moments.map((m) => `${m.ply}:${m.kind}`).join(' '));
    for (const [i, t] of ex.text.entries()) if (cls.moves[i]!.cls !== 'book') console.log(`${plies[i]!.moveNumber}${plies[i]!.color === 'w' ? '.' : '...'} ${t}`);
    expect(acc.white).toBeGreaterThan(0);
    expect(acc.black).toBeGreaterThan(0);
    expect(cls.moves).toHaveLength(plies.length);
    // Every generated explanation must pass the same validator used for LLM output.
    ex.text.forEach((t, i) => expect(validateExplanation(t, ex.facts[i]!), `${i}: ${t}`).toEqual({ ok: true }));
    // Second run is fully cached.
    const again = await runPipeline(registry, annotations, game, plies, services);
    expect(again.ran).toEqual([]);
  }, 300_000);
});
