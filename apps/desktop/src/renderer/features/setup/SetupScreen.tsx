import { useState } from 'react';
import { Button } from '../../design/components';
import { useApp } from '../../lib/appState';
import './setup.css';

const COMMAND = 'brew install stockfish';

export function SetupScreen() {
  const engine = useApp((s) => s.engine);
  const setEngine = useApp((s) => s.setEngine);
  const dismiss = useApp((s) => s.dismissSetup);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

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
        <h1 className="serif setup-title">Margin needs Stockfish</h1>
        <p className="setup-text t-2">
          Every evaluation in Margin comes from Stockfish, the free open-source chess engine, running natively on this Mac. Install it with Homebrew, then
          detect it here.
        </p>
        <div className="setup-command">
          <code className="mono selectable">{COMMAND}</code>
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              void navigator.clipboard.writeText(COMMAND);
              setCopied(true);
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <div className="setup-actions">
          <Button variant="primary" onClick={() => void detect()} disabled={busy}>
            {busy ? 'Looking' : 'Detect again'}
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
