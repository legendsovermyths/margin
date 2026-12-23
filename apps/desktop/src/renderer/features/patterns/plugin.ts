import type { FeaturePlugin } from '../../plugins/registry';
import { PatternsScreen } from './PatternsScreen';

export const patternsPlugin: FeaturePlugin = {
  id: 'patterns',
  routes: [{ path: '/patterns', label: 'Patterns', order: 30, component: PatternsScreen }],
};
