import type { Report } from '@margin/core/guide/report';
import * as reports from '@margin/app/review/reports';
import { syncSoon } from '../sync';
import { getStore } from './store';

/** Moves marked "This looks wrong": kept on this device, and in the account when signed in. */
export const loadReports = async (): Promise<Report[]> => reports.loadReports(await getStore());

export async function saveReport(r: Report): Promise<void> {
  await reports.saveReport(await getStore(), r);
  syncSoon();
}

export async function clearReports(): Promise<void> {
  await reports.clearReports(await getStore());
  syncSoon();
}
