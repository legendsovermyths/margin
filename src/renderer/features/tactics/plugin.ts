import type { FeaturePlugin } from '../../plugins/registry';
import { TacticsScreen } from './TacticsScreen';

export const tacticsPlugin: FeaturePlugin = {
  id: 'tactics-trainer',
  routes: [{ path: '/tactics', label: 'Tactics', order: 20, component: TacticsScreen }],
};
