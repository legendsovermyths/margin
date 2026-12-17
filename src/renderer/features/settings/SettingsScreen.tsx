import { useEffect, useState, type ReactNode } from 'react';
import type { AppInfo } from '@shared/ipc';
import { ENGINE_PRESETS, type EnginePreset } from '@shared/types';
import { Button, Choice, TextField } from '../../design/components';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import './settings.css';

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-label">
        <p>{label}</p>
        {hint && <p className="set-hint t-3">{hint}</p>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

export function SettingsScreen() {
  const settings = useApp((s) => s.settings)!;
  const engine = useApp((s) => s.engine);
  const update = useApp((s) => s.update);
  const setEngine = useApp((s) => s.setEngine);
  const load = useApp((s) => s.load);
  const [info, setInfo] = useState<AppInfo>();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(settings.llm.model);
  const [note, setNote] = useState<string>();

  useEffect(() => {
    void window.margin.app.info().then(setInfo);
  }, []);

  const saveKey = async (value: string | null) => {
    await window.margin.settings.setApiKey(value);
    setKey('');
    await load();
    setNote(value ? 'Key saved, encrypted with the macOS keychain' : 'Key removed');
  };

  const exportLibrary = async () => {
    const [games, summaries] = await Promise.all([db.games.toArray(), db.gameSummary.toArray()]);
    await window.margin.app.saveFile({
      defaultName: 'margin-library.json',
      content: JSON.stringify({ exportedAt: new Date().toISOString(), games, summaries }, null, 1),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
  };

  const clearCache = async () => {
    await db.transaction('rw', db.positions, db.annotations, db.gameSummary, db.games, db.explanations, async () => {
      await db.positions.clear();
      await db.annotations.clear();
      await db.gameSummary.clear();
      await db.explanations.clear();
      await db.games.toCollection().modify((g) => {
        delete g.analysedAt;
        delete g.analysedWith;
      });
    });
    setNote('Analysis cleared. Games stay in the library.');
  };

  const cores = info?.cpus ?? 8;

  return (
    <div className="settings">
      <div className="settings-col">
        <h1 className="serif settings-title">Settings</h1>

        <section className="set-section">
          <h2 className="set-section-title">Engine</h2>
          <Row label="Stockfish" hint={engine?.state === 'ready' ? engine.path : (engine?.message ?? 'Not found')}>
            <span className="mono t-2">{engine?.state === 'ready' ? engine.name : 'Not configured'}</span>
            <Button size="sm" variant="quiet" onClick={() => void window.margin.engine.detect().then(setEngine)}>
              Detect
            </Button>
            <Button size="sm" variant="quiet" onClick={() => void window.margin.engine.pickBinary().then((s) => s && setEngine(s))}>
              Choose binary
            </Button>
          </Row>
          <Row label="Depth" hint="Nodes searched per position. Deeper is slower and a little more accurate. Changing it re-reviews games when you open them.">
            <Choice<EnginePreset>
              value={settings.enginePreset}
              onChange={(v) => void update({ enginePreset: v })}
              items={(Object.keys(ENGINE_PRESETS) as EnginePreset[]).map((p) => ({ id: p, label: `${ENGINE_PRESETS[p].label} · ${ENGINE_PRESETS[p].nodes / 1e6}M` }))}
            />
          </Row>
          <Row label="Parallel searches" hint={`Each search uses one core, so results are reproducible. This Mac has ${cores}.`}>
            <input
              type="number"
              className="field-input set-number mono"
              min={1}
              max={cores}
              value={settings.engineThreads}
              onChange={(e) => {
                const v = Math.max(1, Math.min(cores, Number(e.target.value) || 1));
                void update({ engineThreads: v });
              }}
            />
          </Row>
          <Row label="Hash memory" hint="Shared across the parallel searches, in MB">
            <input
              type="number"
              className="field-input set-number mono"
              min={16}
              max={8192}
              step={64}
              value={settings.engineHashMb}
              onChange={(e) => void update({ engineHashMb: Math.max(16, Math.min(8192, Number(e.target.value) || 256)) })}
            />
          </Row>
        </section>

        <section className="set-section">
          <h2 className="set-section-title">Appearance</h2>
          <Row label="Theme">
            <Choice
              value={settings.theme}
              onChange={(v) => void update({ theme: v })}
              items={[
                { id: 'study', label: 'Study (dark)' },
                { id: 'paper', label: 'Paper (light)' },
              ]}
            />
          </Row>
          <Row label="Board">
            <Choice
              value={settings.boardTheme}
              onChange={(v) => void update({ boardTheme: v })}
              items={[
                { id: 'olive', label: 'Olive' },
                { id: 'slate', label: 'Slate' },
              ]}
            />
          </Row>
        </section>

        <section className="set-section">
          <h2 className="set-section-title">Explanations</h2>
          <p className="set-intro t-2">
            Every explanation is built from engine-verified facts. A language model can reword them to read more naturally. Its wording is only shown when a
            checker confirms it mentions no move, square, piece, number or idea outside those facts; otherwise the original text is used.
          </p>
          <Row label="Reword with a model" hint={settings.llm.hasKey ? 'Gemini key stored' : 'Needs an API key'}>
            <Choice
              value={settings.llm.enabled ? 'on' : 'off'}
              onChange={(v) => void update({ llm: { enabled: v === 'on' } })}
              items={[
                { id: 'off', label: 'Off' },
                { id: 'on', label: 'On' },
              ]}
            />
          </Row>
          <Row label="Model" hint="Google Gemini model name">
            <TextField value={model} onChange={(e) => setModel(e.target.value)} onBlur={() => model.trim() && void update({ llm: { model: model.trim() } })} />
          </Row>
          <Row label="API key" hint="Stored encrypted on this Mac and only used by the app’s main process">
            <TextField type="password" value={key} placeholder={settings.llm.hasKey ? '••••••••' : 'Paste key'} onChange={(e) => setKey(e.target.value)} />
            <Button size="sm" disabled={!key.trim()} onClick={() => void saveKey(key)}>
              Save
            </Button>
            {settings.llm.hasKey && (
              <Button size="sm" variant="quiet" onClick={() => void saveKey(null)}>
                Remove
              </Button>
            )}
          </Row>
        </section>

        <section className="set-section">
          <h2 className="set-section-title">Data</h2>
          <Row label="chess.com username" hint="Used to know which side you played">
            <TextField defaultValue={settings.chesscomUsername ?? ''} onBlur={(e) => void update({ chesscomUsername: e.target.value.trim() || undefined })} />
          </Row>
          <Row label="Library" hint={info ? `Stored in ${info.userData}` : undefined}>
            <Button size="sm" onClick={() => void exportLibrary()}>
              Export JSON
            </Button>
            <Button size="sm" variant="quiet" onClick={() => void clearCache()}>
              Clear analysis
            </Button>
          </Row>
        </section>
        {note && <p className="set-note t-2">{note}</p>}
        <p className="set-foot t-3">
          Margin {info?.version} · GPL-3.0 · Stockfish, chessground and chessops are GPL-3.0 · Openings from lichess-org/chess-openings (CC0)
        </p>
      </div>
    </div>
  );
}
