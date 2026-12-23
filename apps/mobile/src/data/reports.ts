import { REPORTS_KEY, addReport, type Report } from '@margin/core/guide/report';
import { getStore } from './store';

/** Moves marked "This looks wrong", kept on this device until they're shared. */
export async function loadReports(): Promise<Report[]> {
  return (await (await getStore()).getMeta<Report[]>(REPORTS_KEY)) ?? [];
}

export async function saveReport(r: Report): Promise<void> {
  await (await getStore()).putMeta(REPORTS_KEY, addReport(await loadReports(), r));
}

export async function clearReports(): Promise<void> {
  await (await getStore()).putMeta(REPORTS_KEY, []);
}
