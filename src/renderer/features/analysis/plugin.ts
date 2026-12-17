import type { FeaturePlugin } from '../../plugins/registry';
import { AnalysisScreen } from './AnalysisScreen';

export const analysisPlugin: FeaturePlugin = {
  id: 'analysis-board',
  routes: [{ path: '/analysis', label: 'Analysis', order: 10, component: AnalysisScreen }],
};
