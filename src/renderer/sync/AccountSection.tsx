import { useEffect, useState } from 'react';
import { Button, TextField } from '../design/components';
import { Row } from '../features/settings/Row';
import { deleteAccount, sendCode, signInWithGoogle, signOut, syncNow, useSync, verifyCode } from '.';

function ago(at: number | undefined, now: number): string {
  if (!at) return 'Not synced yet';
  const s = Math.round((now - at) / 1000);
  if (s < 60) return 'Synced just now';
  const m = Math.round(s / 60);
  if (m < 60) return `Synced ${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `Synced ${h} h ago` : `Synced on ${new Date(at).toLocaleDateString()}`;
}

/** Settings → Account: optional sign-in that keeps devices in step. */
export function AccountSection() {
  const { user, status, lastSyncedAt, error } = useSync();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await fn();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (user) {
    const state = status === 'syncing' ? 'Syncing' : status === 'offline' ? 'Offline, will sync when the connection is back' : status === 'error' ? `Sync failed: ${error ?? 'unknown error'}` : ago(lastSyncedAt, now);
    return (
      <section className="set-section">
        <h2 className="set-section-title">Account</h2>
        <Row label={user.email ?? 'Signed in'} hint={state}>
          <Button size="sm" disabled={status === 'syncing'} onClick={() => void syncNow()}>
            Sync now
          </Button>
          <Button size="sm" variant="quiet" onClick={() => void run(signOut)}>
            Sign out
          </Button>
        </Row>
        <Row label="Delete account" hint="Deletes your account and everything stored in the cloud. What is on this computer stays.">
          {confirmDelete ? (
            <>
              <Button size="sm" disabled={busy} onClick={() => void run(deleteAccount).then(() => setConfirmDelete(false))}>
                Delete everything in the cloud
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" variant="quiet" onClick={() => setConfirmDelete(true)}>
              Delete account
            </Button>
          )}
        </Row>
        {problem && <p className="set-test is-error">{problem}</p>}
      </section>
    );
  }

  return (
    <section className="set-section">
      <h2 className="set-section-title">Account</h2>
      <Row label="Sync" hint="Optional. Sign in to keep your games, reviews, puzzles, rating, studies and preferences the same on every device. Credentials and engine settings stay on this computer.">
        {sentTo ? (
          <form
            className="set-account"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => verifyCode(sentTo, code));
            }}
          >
            <TextField
              aria-label="Sign-in code"
              className="mono"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Code"
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              autoFocus
            />
            <Button size="sm" variant="primary" type="submit" disabled={busy || code.length < 6}>
              Sign in
            </Button>
            <Button size="sm" variant="quiet" type="button" onClick={() => (setSentTo(undefined), setCode(''))}>
              Use another email
            </Button>
            <p className="set-test t-3">We emailed {sentTo}. Open the link in it on this computer, or type the code if the email shows one.</p>
          </form>
        ) : (
          <form
            className="set-account"
            onSubmit={(e) => {
              e.preventDefault();
              const to = email.trim();
              void run(async () => {
                await sendCode(to);
                setSentTo(to);
              });
            }}
          >
            <TextField aria-label="Email" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button size="sm" type="submit" disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())}>
              Send code
            </Button>
            <Button size="sm" variant="quiet" type="button" disabled={busy} onClick={() => void run(signInWithGoogle)}>
              Continue with Google
            </Button>
          </form>
        )}
      </Row>
      {(problem ?? (status === 'error' ? error : undefined)) && <p className="set-test is-error">{problem ?? error}</p>}
    </section>
  );
}
