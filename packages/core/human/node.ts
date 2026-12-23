import { readFile } from 'node:fs/promises';
import type { InferenceSession } from 'onnxruntime-node';
import { humanMoveProbabilities, type HumanQuery } from './run';

/** For Node (the desktop's main process, and the bench). Maia-3 on ONNX Runtime: what players of a given rating would play. Loaded when the first review needs it. */
export class HumanModel {
  private session?: Promise<InferenceSession>;

  constructor(private readonly file: string) {}

  async moves(items: readonly HumanQuery[]): Promise<Record<string, number>[]> {
    const ort = await import('onnxruntime-node');
    this.session ??= readFile(this.file)
      .then((model) => ort.InferenceSession.create(model, { graphOptimizationLevel: 'all', intraOpNumThreads: 2 }))
      .catch((e) => {
        this.session = undefined;
        throw e;
      });
    const session = await this.session;
    return humanMoveProbabilities(items, async (x, n) => {
      const r = await session.run({
        tokens: new ort.Tensor('float32', x.tokens, [n, 64, 12]),
        elo_self: new ort.Tensor('float32', x.self, [n]),
        elo_oppo: new ort.Tensor('float32', x.opponent, [n]),
      });
      return r.logits_move!.data as Float32Array;
    });
  }
}
