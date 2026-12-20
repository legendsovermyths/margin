import type { ComponentType } from 'react';
import type { AnalysisPass } from '@margin/core/pipeline/types';
import { PassRegistry } from '@margin/core/pipeline/registry';
import type { ReviewData } from '../features/review/useReviewData';

export interface ReviewTabProps {
  data: ReviewData;
  ply: number;
  onJump(ply: number): void;
}

/** A tab under the Review screen's eval graph. */
export interface ReviewTab {
  id: string;
  title: string;
  order: number;
  component: ComponentType<ReviewTabProps>;
  /** Hide the tab when it has nothing to show for this game. */
  available?(data: ReviewData): boolean;
}

/** A top-level screen reachable from the navigation. */
export interface RouteContribution {
  path: string;
  label: string;
  order: number;
  component: ComponentType;
}

/**
 * A feature plugin contributes analysis passes and UI. Future features
 * (insights dashboard, tactics trainer) register here without changing core code.
 */
export interface FeaturePlugin {
  id: string;
  passes?: AnalysisPass[];
  reviewTabs?: ReviewTab[];
  routes?: RouteContribution[];
}

const plugins: FeaturePlugin[] = [];
let registry: PassRegistry | null = null;

export function registerPlugin(p: FeaturePlugin): void {
  if (plugins.some((x) => x.id === p.id)) return;
  plugins.push(p);
  registry = null;
}

export function passRegistry(): PassRegistry {
  if (!registry) {
    registry = new PassRegistry();
    for (const p of plugins) if (p.passes?.length) registry.register(...p.passes);
  }
  return registry;
}

export function reviewTabs(): ReviewTab[] {
  return plugins.flatMap((p) => p.reviewTabs ?? []).sort((a, b) => a.order - b.order);
}

export function routes(): RouteContribution[] {
  return plugins.flatMap((p) => p.routes ?? []).sort((a, b) => a.order - b.order);
}
