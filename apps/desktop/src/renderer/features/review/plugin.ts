import { corePasses } from '@margin/core/pipeline/passes';
import type { FeaturePlugin } from '../../plugins/registry';
import { EndgameTab, MaterialTab, MomentsTab, ReportTab, TacticsTab, TimeTab } from './tabs';

/** The Review feature: all core analysis passes plus the tabs under the eval graph. */
export const coreReviewPlugin: FeaturePlugin = {
  id: 'core-review',
  passes: corePasses,
  reviewTabs: [
    { id: 'report', title: 'Report', order: 10, component: ReportTab },
    { id: 'moments', title: 'Key moments', order: 20, component: MomentsTab },
    { id: 'tactics', title: 'Tactics', order: 30, component: TacticsTab },
    { id: 'time', title: 'Time', order: 40, component: TimeTab },
    { id: 'material', title: 'Material', order: 50, component: MaterialTab },
    { id: 'endgame', title: 'Endgame', order: 60, component: EndgameTab },
  ],
};
