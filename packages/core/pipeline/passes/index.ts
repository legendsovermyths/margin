import type { AnalysisPass } from '../types';
import { accuracyPass } from './accuracy';
import { classifyPass } from './classify';
import { duelPass } from './duel';
import { enginePass } from './engine';
import { explainPass } from './explain';
import { humanPass } from './human';
import { ideasPass } from './ideas';
import { keyMomentsPass } from './keyMoments';
import { materialPass } from './material';
import { openingPass } from './opening';
import { phasePass } from './phase';
import { summaryPass } from './summary';
import { tablebasePass } from './tablebase';
import { tacticsPass } from './tactics';
import { threatCheckPass } from './threatcheck';
import { timePass } from './time';
import { verifyPass } from './verify';
import { winprobPass } from './winprob';

/** The passes behind the Review screen, in a sensible default order. */
export const corePasses: AnalysisPass[] = [
  enginePass,
  winprobPass,
  openingPass,
  phasePass,
  materialPass,
  tablebasePass,
  duelPass,
  humanPass,
  classifyPass,
  accuracyPass,
  tacticsPass,
  timePass,
  keyMomentsPass,
  ideasPass,
  threatCheckPass,
  verifyPass,
  explainPass,
  summaryPass,
] as AnalysisPass[];

export type { EngineOutput } from './engine';
export type { DuelOutput } from './duel';
export type { HumanOutput } from './human';
export type { WinprobOutput } from './winprob';
export type { OpeningOutput } from './opening';
export type { PhaseOutput } from './phase';
export type { MaterialOutput } from './material';
export type { TablebaseOutput } from './tablebase';
export type { ClassifyOutput } from './classify';
export type { AccuracyOutput, ByColor } from './accuracy';
export type { TacticsOutput } from './tactics';
export type { ThreatCheckOutput, ThreatProbe } from './threatcheck';
export type { VerifyOutput } from './verify';
export type { TimeOutput } from './time';
export type { KeyMomentsOutput, KeyMoment, MomentKind } from './keyMoments';
export type { ExplainOutput } from './explain';
export type { IdeasOutput } from './ideas';
export type { GameSummary } from './summary';
