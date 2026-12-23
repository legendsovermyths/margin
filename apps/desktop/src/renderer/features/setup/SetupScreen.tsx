import { useState } from 'react';
import { Button } from '../../design/components';
import { useApp } from '../../lib/appState';
import './setup.css';

export function SetupScreen() {
  const engine = useApp((s) => s.engine);
  const setEngine = useApp((s) => s.setEngine);
  const dismiss = useApp((s) => s.dismissSetup);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // Found, but it didn't answer: installing it is not the remedy.
  const silent = engine?.state === 'error';
  const command = silent ? 'brew reinstall stockfish' : 'brew install stockfish';

  const detect = async () => {
    setBusy(true);
    setEngine(await window.margin.engine.detect());
    setBusy(false);
  };
  const pick = async () => {
    const s = await window.margin.engine.pickBinary();
    if (s) setEngine(s);
  };

  return (
    <div className="setup">
      <div className="setup-col">
        <h1 className="serif setup-title">{silent ? 'Stockfish isn’t answering' : 'Margin needs Stockfish'}</h1>
        <p className="setup-text t-2">
          {silent
            ? 'Stockfish is on this Mac, but it didn’t start properly. This can happen when the Mac is very busy. Try again in a moment. If it keeps happening, reinstall it.'
            : 'Every evaluation in Margin comes from Stockfish, the free open-source chess engine, running natively on this Mac. Install it with Homebrew, then detect it here.'}
        </p>
        <div className="setup-command">
          <code className="mono selectable">{command}</code>
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              void navigator.clipboard.writeText(command);
              setCopied(true);
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <div className="setup-actions">
          <Button variant="primary" onClick={() => void detect()} disabled={busy}>
            {busy ? 'Looking' : silent ? 'Try again' : 'Detect again'}
          </Button>
          <Button onClick={() => void pick()}>Choose binary</Button>
        </div>
        {engine?.message && <p className="setup-status t-3">{engine.message}</p>}
        <button className="setup-skip t-3" onClick={dismiss}>
          Browse the library without an engine
        </button>
      </div>
    </div>
  );
}
