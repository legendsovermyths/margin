import type { FeaturePlugin } from '../../plugins/registry';
import { YouScreen } from './YouScreen';

export const youPlugin: FeaturePlugin = {
  id: 'you',
  routes: [{ path: '/you', label: 'You', order: 30, component: YouScreen }],
};
