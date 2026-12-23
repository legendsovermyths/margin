import { registerPlugin } from './registry';
import { coreReviewPlugin } from '../features/review/plugin';
import { analysisPlugin } from '../features/analysis/plugin';
import { patternsPlugin } from '../features/patterns/plugin';
import { tacticsPlugin } from '../features/tactics/plugin';

/** Feature plugins. Each contributes passes, Review tabs and/or top-level screens. */
export function installPlugins(): void {
  registerPlugin(coreReviewPlugin);
  registerPlugin(analysisPlugin);
  registerPlugin(tacticsPlugin);
  registerPlugin(patternsPlugin);
}
