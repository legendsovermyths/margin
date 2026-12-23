import { useLiveQuery } from 'dexie-react-hooks';
import { REPORTS_KEY, type Report } from '@margin/core/guide/report';
import { Button } from '../../design/components';
import { db } from '../../db/schema';
import { Row } from './Row';

/** Moves marked "This looks wrong", kept on this Mac until they're exported. */
export function ReportsRow() {
  const reports = useLiveQuery(async () => ((await db.meta.get(REPORTS_KEY))?.value as Report[] | undefined) ?? [], []);
  if (!reports) return null;
  const n = reports.length;
  return (
    <Row label="Reports" hint={n ? `${n === 1 ? 'One move' : `${n} moves`} you marked as wrong. The file holds the positions, what Margin said and your notes. Nothing is sent anywhere.` : 'Use “This looks wrong” under a move, and it’s kept here so it can be checked.'}>
      {n > 0 && (
        <>
          <Button size="sm" onClick={() => void window.margin.app.saveFile({ defaultName: 'margin-reports.json', content: JSON.stringify(reports, null, 2), filters: [{ name: 'JSON', extensions: ['json'] }] })}>
            Export
          </Button>
          <Button size="sm" variant="quiet" onClick={() => void db.meta.delete(REPORTS_KEY)}>
            Clear
          </Button>
        </>
      )}
    </Row>
  );
}
