import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/ipc';
import { LEVELS } from '@margin/core/level/rating';
import { DEFAULT_LLM_MODEL, ENGINE_PRESETS, type EnginePreset, type LlmProvider, type CoachPersonaSetting, type BoardTheme } from '@margin/core/types';
import { Button, Choice, TextField } from '../../design/components';
import { STOPS } from '@margin/core/guide/guide';
import { ReportsRow } from './ReportsRow';
import { Row } from './Row';
import { AccountSection } from '../../sync/AccountSection';
import { syncAvailable } from '../../sync';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import { PIECE_SETS, pieceUrl } from '../../design/pieces';
import { play } from '../../lib/sound';
import { useTrainerConfig } from '../tactics/store';
import { PERSONAS, type CoachPersona } from '@margin/core/coach/prompt';
import './settings.css';


const BOARDS: { id: BoardTheme; label: string }[] = [
  { id: 'green', label: 'Green' },
  { id: 'brown', label: 'Brown' },
  { id: 'walnut', label: 'Walnut' },
  { id: 'sand', label: 'Sand' },
  { id: 'slate', label: 'Blue' },
  { id: 'ice', label: 'Ice' },
  { id: 'purple', label: 'Purple' },
  { id: 'coral', label: 'Coral' },
  { id: 'grey', label: 'Grey' },
  { id: 'olive', label: 'Olive' },
];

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

  const [pasteOpen, setPasteOpen] = useState(false);
  const [lichessToken, setLichessToken] = useState('');
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string }>();

  const saveKey = async (value: string | null) => {
    try {
      await window.margin.settings.setApiKey(value);
      setKey('');
      setPasteOpen(false);
      await load();
      setNote(value ? 'Credential saved, encrypted on this Mac' : 'Credential removed');
    } catch (e) {
      setNote((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };

  const importFile = async () => {
    try {
      const s = await window.margin.settings.importCredentialFile();
      if (s) {
        await load();
        setNote('Service account saved, encrypted on this Mac');
      }
    } catch (e) {
      setNote((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTest(undefined);
    const r = await window.margin.llm.test();
    setTesting(false);
    if (r.status === 'ok') setTest({ ok: true, text: `${r.model}: “${r.text}”` });
    else if (r.status === 'rejected') setTest({ ok: false, text: `The model answered, but the checker rejected it (${r.reason}). The original text would be shown.` });
    else if (r.status === 'error') setTest({ ok: false, text: r.message });
    else setTest({ ok: false, text: 'No credential configured' });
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
    await db.transaction('rw', db.positions, db.annotations, db.gameSummary, db.games, async () => {
      await db.positions.clear();
      await db.annotations.clear();
      await db.gameSummary.clear();
      await db.games.toCollection().modify((g) => {
        delete g.analysedAt;
        delete g.analysedWith;
      });
    });
    setNote('Analysis cleared. Games stay in the library.');
  };

  const training = useTrainerConfig();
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
          <Row label="Depth" hint="Positions searched on every close move, after a quick look at the whole game. Deeper is slower and a little more accurate. Changing it re-reviews games when you open them.">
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
          <Row label="Hash memory" hint="For the analysis board, in MB. Reviews use a fixed size so grades are the same on every device">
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
          <Row label="Pieces">
            <div className="piece-sets" role="radiogroup" aria-label="Piece set">
              {PIECE_SETS.map((p) => (
                <button
                  key={p.id}
                  role="radio"
                  aria-checked={settings.pieceSet === p.id}
                  className="piece-set"
                  onClick={() => void update({ pieceSet: p.id })}
                  title={p.label}
                >
                  <span className="piece-set-preview">
                    <img src={pieceUrl(p.id, 'wN')} alt="" />
                    <img src={pieceUrl(p.id, 'bQ')} alt="" />
                  </span>
                  <span className="piece-set-label">{p.label}</span>
                </button>
              ))}
            </div>
          </Row>
          <Row label="Sound" hint="Move, capture, check and castle sounds while you step through a game">
            <Choice
              value={settings.sound ? 'on' : 'off'}
              onChange={(v) => {
                void update({ sound: v === 'on' });
                if (v === 'on') play('move');
              }}
              items={[
                { id: 'on', label: 'On' },
                { id: 'off', label: 'Off' },
              ]}
            />
          </Row>
          <Row label="Board">
            <div className="piece-sets" role="radiogroup" aria-label="Board colours">
              {BOARDS.map((b) => (
                <button
                  key={b.id}
                  role="radio"
                  aria-checked={settings.boardTheme === b.id}
                  className="piece-set"
                  data-board={b.id}
                  onClick={() => void update({ boardTheme: b.id })}
                  title={b.label}
                >
                  <span className="board-swatch" aria-hidden="true" />
                  <span className="piece-set-label">{b.label}</span>
                </button>
              ))}
            </div>
          </Row>
        </section>

        <section className="set-section">
          <h2 className="set-section-title">Review</h2>
          <Row
            label="My level"
            hint="Whose standard your moves are judged by. Automatic uses your rating in each game: an error counts when players like you could have found better, and the rest become finer points. Pick a higher level to be pushed, or Strict to be judged like a master. Accuracy never changes."
          >
            <select
              className="field-input"
              aria-label="My level"
              value={String(settings.level)}
              onChange={(e) => void update({ level: e.target.value === 'auto' || e.target.value === 'strict' ? e.target.value : Number(e.target.value) })}
            >
              <option value="auto">Automatic</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l} on chess.com
                </option>
              ))}
              <option value="strict">Strict</option>
            </select>
          </Row>
          <Row label="Try before the answer" hint="In a guided review you play your own move at each moment first. Turn it off to go straight to the answers.">
            <Choice
              value={settings.tryFirst ? 'on' : 'off'}
              onChange={(v) => void update({ tryFirst: v === 'on' })}
              items={[
                { id: 'on', label: 'On' },
                { id: 'off', label: 'Off' },
              ]}
            />
          </Row>
          <Row label="Next stops at" hint="Where Next and Enter take you in a review">
            <Choice value={settings.stopAt} onChange={(v) => void update({ stopAt: v })} items={[...STOPS]} />
          </Row>
          <Row label="Explanations" hint="Short leaves out how many players find it, and what to do next time">
            <Choice
              value={settings.notes}
              onChange={(v) => void update({ notes: v })}
              items={[
                { id: 'full', label: 'Full' },
                { id: 'short', label: 'Short' },
              ]}
            />
          </Row>
          <Row label="Read aloud" hint="Say each explanation while you step through a review">
            <Choice
              value={settings.readAloud ? 'on' : 'off'}
              onChange={(v) => void update({ readAloud: v === 'on' })}
              items={[
                { id: 'on', label: 'On' },
                { id: 'off', label: 'Off' },
              ]}
            />
          </Row>
          <ReportsRow />
        </section>

        <section className="set-section">
          <h2 className="set-section-title">Analysis</h2>
          <Row
            label="Lichess token"
            hint={
              settings.hasLichessToken
                ? 'Stored encrypted on this Mac. Enables the Lichess players opening explorer.'
                : 'Optional. The masters explorer works without one; the Lichess players explorer needs a free token from lichess.org/account/oauth/token (no scopes needed).'
            }
          >
            <TextField type="password" value={lichessToken} placeholder={settings.hasLichessToken ? '••••••••' : 'lip_…'} onChange={(e) => setLichessToken(e.target.value)} />
            <Button
              size="sm"
              disabled={!lichessToken.trim()}
              onClick={() =>
                void window.margin.settings.setLichessToken(lichessToken).then(async () => {
                  setLichessToken('');
                  await load();
                  setNote('Lichess token saved, encrypted on this Mac');
                })
              }
            >
              Save
            </Button>
            {settings.hasLichessToken && (
              <Button size="sm" variant="quiet" onClick={() => void window.margin.settings.setLichessToken(null).then(load)}>
                Remove
              </Button>
            )}
          </Row>
        </section>

        <section className="set-section">
          <h2 className="set-section-title">Training</h2>
          <Row label="Weekly goal" hint="Days a week you mean to train. A day counts after four puzzles of its session.">
            <Choice
              value={String(training.weeklyGoal)}
              onChange={(v) => training.set({ weeklyGoal: Number(v) })}
              items={['3', '4', '5', '7'].map((n) => ({ id: n, label: `${n} days` }))}
            />
          </Row>
          <Row label="New games" hint="When you open Tactics, fetch your latest chess.com games and review the newest three, so training uses what you just played">
            <Choice
              value={training.newGames ? 'on' : 'off'}
              onChange={(v) => training.set({ newGames: v === 'on' })}
              items={[
                { id: 'on', label: 'Review automatically' },
                { id: 'off', label: 'Off' },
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
          <Row label="Reword with a model" hint={settings.llm.hasKey ? undefined : 'Needs a credential below'}>
            <Choice
              value={settings.llm.enabled ? 'on' : 'off'}
              onChange={(v) => void update({ llm: { enabled: v === 'on' } })}
              items={[
                { id: 'off', label: 'Off' },
                { id: 'on', label: 'On' },
              ]}
            />
          </Row>
          <Row
            label="Coach"
            hint={
              settings.coachPersona === 'off'
                ? 'No game story or moment comments'
                : `${PERSONAS[settings.coachPersona].hint}. Writes a short game story and comments on key moments after each review, using only the engine facts and a fixed list of chess principles; anything the checker can't confirm is dropped.`
            }
          >
            <Choice<CoachPersonaSetting>
              value={settings.coachPersona ?? 'warm'}
              onChange={(v) => void update({ coachPersona: v })}
              items={[
                ...(Object.keys(PERSONAS) as CoachPersona[]).map((id) => ({ id, label: PERSONAS[id].label })),
                { id: 'off' as const, label: 'Off' },
              ]}
            />
          </Row>
          <Row label="Provider" hint={settings.llm.provider === 'vertex' ? 'Gemini on Google Cloud, signed in with a service account' : 'Gemini Developer API, with an API key'}>
            <Choice<LlmProvider>
              value={settings.llm.provider}
              onChange={(v) => void update({ llm: { provider: v } })}
              items={[
                { id: 'vertex', label: 'Vertex AI' },
                { id: 'gemini', label: 'Gemini API' },
              ]}
            />
          </Row>
          <Row label="Model" hint={`Default ${DEFAULT_LLM_MODEL}`}>
            <TextField value={model} onChange={(e) => setModel(e.target.value)} onBlur={() => model.trim() && void update({ llm: { model: model.trim() } })} />
          </Row>
          {settings.llm.provider === 'vertex' ? (
            <Row
              label="Service account"
              hint={
                settings.llm.keySource === 'stored'
                  ? `Stored encrypted on this Mac${settings.llm.project ? ` · project ${settings.llm.project}` : ''}`
                  : settings.llm.keySource === 'env'
                    ? `From the VERTEX_AI_SERVICE_ACCOUNT environment variable${settings.llm.project ? ` · project ${settings.llm.project}` : ''}`
                    : 'A Google Cloud service-account key (JSON) with Vertex AI access'
              }
            >
              <Button size="sm" onClick={() => void importFile()}>
                Choose JSON file
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setPasteOpen((o) => !o)}>
                {pasteOpen ? 'Cancel' : 'Paste JSON'}
              </Button>
              {settings.llm.keySource === 'stored' && (
                <Button size="sm" variant="quiet" onClick={() => void saveKey(null)}>
                  Remove
                </Button>
              )}
              {pasteOpen && (
                <div className="set-paste">
                  <textarea
                    className="pgn-input mono selectable"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    placeholder={'{ "type": "service_account", "project_id": "…", "client_email": "…", "private_key": "…" }'}
                    spellCheck={false}
                  />
                  <Button size="sm" disabled={!key.trim()} onClick={() => void saveKey(key)}>
                    Save
                  </Button>
                </div>
              )}
            </Row>
          ) : (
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
          )}
          <Row label="Check" hint="Rewords a sample explanation and runs it through the checker">
            <Button size="sm" disabled={!settings.llm.hasKey || testing} onClick={() => void runTest()}>
              {testing ? 'Asking the model' : 'Test'}
            </Button>
            {test && <p className={`set-test ${test.ok ? '' : 'is-error'}`}>{test.text}</p>}
          </Row>
        </section>

        {syncAvailable && <AccountSection />}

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
