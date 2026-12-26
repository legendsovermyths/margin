import { REPORTS_KEY, addReport, reportId, type Report } from '@margin/core/guide/report';
import { outboxRow, type SyncStore } from '../sync/store';

type Store = Pick<SyncStore, 'getMeta' | 'putMeta' | 'outboxPut'>;

/** Moves marked "This looks wrong". */
export async function loadReports(store: Pick<Store, 'getMeta'>): Promise<Report[]> {
  return (await store.getMeta<Report[]>(REPORTS_KEY)) ?? [];
}

/** Keep a report, and queue it for the account. */
export async function saveReport(store: Store, r: Report): Promise<void> {
  await store.putMeta(REPORTS_KEY, addReport(await loadReports(store), r));
  await store.outboxPut([outboxRow('reports', reportId(r), r.at)]);
}

export async function clearReports(store: Store, now = Date.now()): Promise<void> {
  const reports = await loadReports(store);
  await store.putMeta(REPORTS_KEY, []);
  await store.outboxPut(reports.map((r) => outboxRow('reports', reportId(r), now)));
}
