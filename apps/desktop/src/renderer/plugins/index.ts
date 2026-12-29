import { registerPlugin } from './registry';
import { coreReviewPlugin } from '../features/review/plugin';
import { analysisPlugin } from '../features/analysis/plugin';
import { tacticsPlugin } from '../features/tactics/plugin';
import { youPlugin } from '../features/you/plugin';

/** Feature plugins. Each contributes passes, Review tabs and/or top-level screens. */
export function installPlugins(): void {
  registerPlugin(coreReviewPlugin);
  registerPlugin(analysisPlugin);
  registerPlugin(tacticsPlugin);
  registerPlugin(youPlugin);
}
