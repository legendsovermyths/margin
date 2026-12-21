import { describe, expect, it } from 'vitest';
import type { PassContext } from '../types';
import { keyMomentsPass } from './keyMoments';

// A real rapid game (IndigoEquipment–anibitte, 1-0): equal until 10...h6, then Black's mistakes
// 11...Be6, 12...Bxh3 and 13...Qd6 lose it. White's chances rise from 51% to 100% without one move
// crossing 50%, so only the mistakes mark where it turned.
const GAME = {
  moves: [{"cls": "book", "loss": 0.006, "bestWin": 52.575, "afterWin": 52.024, "secondWin": 52.483}, {"cls": "book", "loss": 0, "bestWin": 47.976, "afterWin": 47.976, "secondWin": 47.058}, {"cls": "book", "loss": 0.027, "bestWin": 52.024, "afterWin": 49.356, "secondWin": 51.38}, {"cls": "best", "loss": 0.002, "bestWin": 50.644, "afterWin": 50.46, "secondWin": 50.552}, {"cls": "excellent", "loss": 0.01, "bestWin": 49.54, "afterWin": 48.528, "secondWin": 49.448}, {"cls": "excellent", "loss": 0.01, "bestWin": 51.472, "afterWin": 50.46, "secondWin": 50.276}, {"cls": "best", "loss": 0.008, "bestWin": 49.54, "afterWin": 48.712, "secondWin": 48.16}, {"cls": "excellent", "loss": 0.015, "bestWin": 51.288, "afterWin": 49.816, "secondWin": 49.908}, {"cls": "excellent", "loss": 0.018, "bestWin": 50.184, "afterWin": 48.344, "secondWin": 48.804}, {"cls": "best", "loss": 0.006, "bestWin": 51.656, "afterWin": 51.012, "secondWin": 51.104}, {"cls": "best", "loss": 0.013, "bestWin": 48.988, "afterWin": 47.7, "secondWin": 48.16}, {"cls": "excellent", "loss": 0.024, "bestWin": 52.3, "afterWin": 49.908, "secondWin": 50.368}, {"cls": "excellent", "loss": 0.028, "bestWin": 50.092, "afterWin": 47.333, "secondWin": 49.448}, {"cls": "best", "loss": 0.006, "bestWin": 52.667, "afterWin": 52.116, "secondWin": 8.425}, {"cls": "excellent", "loss": 0.021, "bestWin": 47.884, "afterWin": 45.776, "secondWin": 47.241}, {"cls": "good", "loss": 0.068, "bestWin": 54.224, "afterWin": 47.425, "secondWin": 53.95}, {"cls": "best", "loss": 0, "bestWin": 52.575, "afterWin": 53.126, "secondWin": 52.208}, {"cls": "excellent", "loss": 0.039, "bestWin": 46.874, "afterWin": 42.959, "secondWin": 46.783}, {"cls": "good", "loss": 0.057, "bestWin": 57.041, "afterWin": 51.38, "secondWin": 55.501}, {"cls": "inaccuracy", "loss": 0.169, "bestWin": 48.62, "afterWin": 31.737, "secondWin": 45.319}, {"cls": "best", "loss": 0.029, "bestWin": 68.263, "afterWin": 65.324, "secondWin": 62.868}, {"cls": "mistake", "loss": 0.229, "bestWin": 34.676, "afterWin": 11.773, "secondWin": 24.887}, {"cls": "inaccuracy", "loss": 0.093, "bestWin": 88.227, "afterWin": 78.949, "secondWin": 85.777}, {"cls": "mistake", "loss": 0.17, "bestWin": 21.051, "afterWin": 4.016, "secondWin": 17.453}, {"cls": "best", "loss": 0, "bestWin": 95.984, "afterWin": 97.372, "secondWin": 77.699}, {"cls": "mistake", "loss": 0.026, "bestWin": 2.628, "afterWin": 0, "secondWin": 0}, {"cls": "best", "loss": 0, "bestWin": 100, "afterWin": 100, "secondWin": 96.868}],
  win: [52.575, 52.024, 52.024, 49.356, 49.54, 48.528, 49.54, 48.712, 50.184, 48.344, 48.988, 47.7, 50.092, 47.333, 47.884, 45.776, 52.575, 53.126, 57.041, 51.38, 68.263, 65.324, 88.227, 78.949, 95.984, 97.372, 100, 100],
  plies: [{"color": "w", "uci": "e2e4", "san": "e4"}, {"color": "b", "uci": "e7e5", "san": "e5"}, {"color": "w", "uci": "d2d3", "san": "d3"}, {"color": "b", "uci": "b8c6", "san": "Nc6"}, {"color": "w", "uci": "b1c3", "san": "Nc3"}, {"color": "b", "uci": "g8f6", "san": "Nf6"}, {"color": "w", "uci": "c3d5", "san": "Nd5"}, {"color": "b", "uci": "f8c5", "san": "Bc5"}, {"color": "w", "uci": "d5f6", "san": "Nxf6+"}, {"color": "b", "uci": "g7f6", "san": "gxf6"}, {"color": "w", "uci": "c1e3", "san": "Be3"}, {"color": "b", "uci": "d7d6", "san": "d6"}, {"color": "w", "uci": "e3c5", "san": "Bxc5"}, {"color": "b", "uci": "d6c5", "san": "dxc5"}, {"color": "w", "uci": "f1e2", "san": "Be2"}, {"color": "b", "uci": "e8g8", "san": "O-O"}, {"color": "w", "uci": "d1d2", "san": "Qd2"}, {"color": "b", "uci": "c6d4", "san": "Nd4"}, {"color": "w", "uci": "e2d1", "san": "Bd1"}, {"color": "b", "uci": "h7h6", "san": "h6"}, {"color": "w", "uci": "d2h6", "san": "Qxh6"}, {"color": "b", "uci": "c8e6", "san": "Be6"}, {"color": "w", "uci": "g1h3", "san": "Nh3"}, {"color": "b", "uci": "e6h3", "san": "Bxh3"}, {"color": "w", "uci": "g2h3", "san": "gxh3"}, {"color": "b", "uci": "d8d6", "san": "Qd6"}, {"color": "w", "uci": "h1g1", "san": "Rg1#"}],
};

function run(game = GAME) {
  const outputs: Record<string, unknown> = {
    winprob: { winsWhite: game.win },
    classify: { moves: game.moves },
    tablebase: { changes: [] },
  };
  const ctx = { plies: game.plies, get: (id: string) => outputs[id] } as unknown as PassContext;
  return keyMomentsPass.run(ctx);
}

describe('key moments', () => {
  it('marks costly mistakes even when no move crosses 50%', async () => {
    const { moments } = await run();
    expect(moments.filter((m) => m.kind === 'mistake').map((m) => GAME.plies[m.ply]!.san)).toEqual(['Be6', 'Bxh3', 'Qd6']);
  });

  it('does not mark inaccuracies or good moves', async () => {
    const { moments } = await run();
    for (const m of moments) expect(['inaccuracy', 'good', 'book', 'excellent', 'best']).not.toContain(m.cls);
  });
});
