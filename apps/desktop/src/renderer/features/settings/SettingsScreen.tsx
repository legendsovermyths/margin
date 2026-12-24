import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/ipc';
import { LEVELS } from '@margin/core/level/rating';
import { ENGINE_PRESETS, type EnginePreset, type BoardTheme } from '@margin/core/types';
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
  const [note, setNote] = useState<string>();

  useEffect(() => {
    void window.margin.app.info().then(setInfo);
  }, []);

  const [lichessToken, setLichessToken] = useState('');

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
          <Row label="Explanations" hint="Short leaves out the finer points and what to do next time">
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
          {syncAvailable && (
            <Row label="Game summaries" hint="When you're signed in, an AI model tells how each game went in a few lines. It gets the moves and Margin's findings, never names. Off, or signed out, Margin writes them itself.">
              <Choice
                value={settings.summaries ? 'on' : 'off'}
                onChange={(v) => void update({ summaries: v === 'on' })}
                items={[
                  { id: 'on', label: 'On' },
                  { id: 'off', label: 'Off' },
                ]}
              />
            </Row>
          )}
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
