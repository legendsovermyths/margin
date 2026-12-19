import type { AnalysisPass } from '../types';
import { evalWinWhite, lineCpWhite } from '../../maths/winprob';
import type { EngineOutput } from './engine';

export interface WinprobOutput {
  /** White win% for positions 0..N. */
  winsWhite: number[];
  /** Centipawns (White PoV, mate as ±10000 − distance) for positions 0..N. */
  cpWhite: number[];
}

export const winprobPass: AnalysisPass<WinprobOutput> = {
  id: 'winprob',
  label: 'Win probability',
  version: 2,
  requires: ['engine'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    return {
      winsWhite: evals.map((e) => evalWinWhite(e)),
      cpWhite: evals.map((e) => (e.lines[0] ? lineCpWhite(e.lines[0]) : 0)),
    };
  },
};
