import { registerPlugin } from './registry';
import { coreReviewPlugin } from '../features/review/plugin';
import { analysisPlugin } from '../features/analysis/plugin';

/** Feature plugins. M5 (insights) and M6 (trainer) will be added here. */
export function installPlugins(): void {
  registerPlugin(coreReviewPlugin);
  registerPlugin(analysisPlugin);
}
