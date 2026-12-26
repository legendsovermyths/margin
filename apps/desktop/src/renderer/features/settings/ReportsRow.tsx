import { useLiveQuery } from 'dexie-react-hooks';
import { clearReports, loadReports } from '@margin/app/review/reports';
import { Button } from '../../design/components';
import { db } from '../../db/schema';
import { syncSoon, useSync } from '../../sync';
import { dexieSyncStore } from '../../sync/store';
import { Row } from './Row';

const store = dexieSyncStore(db);

/** Moves marked "This looks wrong": kept here, and in the account when signed in. */
export function ReportsRow() {
  const reports = useLiveQuery(() => loadReports(store), []);
  const signedIn = useSync((s) => !!s.user);
  if (!reports) return null;
  const n = reports.length;
  return (
    <Row label="Reports" hint={n ? `${n === 1 ? 'One move' : `${n} moves`} you marked as wrong. The file holds the positions, what Margin said and your notes. ${signedIn ? 'They’re kept in your account too, so they can be looked into.' : 'Sign in to keep them in your account too.'}` : 'Use “This looks wrong” under a move, and it’s kept here so it can be checked.'}>
      {n > 0 && (
        <>
          <Button size="sm" onClick={() => void window.margin.app.saveFile({ defaultName: 'margin-reports.json', content: JSON.stringify(reports, null, 2), filters: [{ name: 'JSON', extensions: ['json'] }] })}>
            Export
          </Button>
          <Button size="sm" variant="quiet" onClick={() => void clearReports(store).then(syncSoon)}>
            Clear
          </Button>
        </>
      )}
    </Row>
  );
}
