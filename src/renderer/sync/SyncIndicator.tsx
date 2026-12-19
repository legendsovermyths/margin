import { Link } from 'react-router-dom';
import { useSync } from '.';

/** Quiet sync state in the top bar; nothing when signed out. */
export function SyncIndicator() {
  const { user, status } = useSync();
  if (!user) return null;
  if (status === 'error')
    return (
      <Link to="/settings" className="t-2 sync-indicator">
        {' · '}Sync failed
      </Link>
    );
  return <span className="t-3 sync-indicator">{` · ${status === 'syncing' ? 'Syncing' : status === 'offline' ? 'Offline' : 'Synced'}`}</span>;
}
