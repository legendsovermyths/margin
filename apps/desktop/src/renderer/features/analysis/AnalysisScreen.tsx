import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EngineLine } from '@margin/core/types';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { chessgroundDests } from 'chessops/compat';
import { addMove, createTree, mainlinePath, nodeAt, nodesOn, pgnToTree, playersTitle, treeToPgn, type Path, type Shape, type TreeNode } from '@margin/core/analysis/tree';
import { INITIAL_FEN, fenKey, tryPositionFromFen } from '@margin/core/chess/position';
import { openingAt } from '@margin/core/openings/book';
import { evalWinWhite, formatEval } from '@margin/core/maths/winprob';
import { Button, Kbd, Sheet, Tabs } from '../../design/components';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import { moveArrow } from '../../lib/arrows';
import { moveSound } from '@margin/app/lib/moveSound';
import { play as playSound } from '../../lib/sound';
import { useTween } from '../../lib/useTween';
import { Board } from '../review/Board';
import { PromotionPicker } from '../review/PromotionPicker';
import { ideaShapes } from '../review/ideaShapes';
import { IconFirst, IconFlip, IconLast, IconNext, IconPrev, IconRedo, IconTrash, IconUndo } from '../../design/icons';
import { BoardEditor } from './BoardEditor';
import { MoveTree } from './MoveTree';
import { ExplorerPanel } from './ExplorerPanel';
import { AnnotationPanel, EnginePanel, TablebasePanel } from './panels';
import { StudiesSidebar } from './StudiesSidebar';
import { ComparePanel } from './ComparePanel';
import { UnderstandPanel } from './UnderstandPanel';
import { ViewMenu } from './ViewMenu';
import { keepPreview, useBoard, useMode, undoStep, usePractice, usePreview, useView } from './store';
import { useComparison, useExplanation } from '@margin/app/analysis/explain';
import { numbered, playHere, startCompare, useShown } from '@margin/app/analysis/shown';
import { goalResult, practiseView, usePractise } from '@margin/app/analysis/practise';
import { closerShapes, inspectAt, knownEval, touchText, useCloser, useLineGraph } from '@margin/app/analysis/tools';
import { useExplainEngine } from './explainEngine';
import { Bookmarks } from './Bookmarks';
import { LineGraph } from './LineGraph';
import { PractiseNote, PractiseSetup } from './PractisePanel';
import './persist';
import { pieceCount, useExplorer, useLiveEngine, useMyGames, useTablebase, useThreat } from './hooks';
import { numberedLine } from '../../lib/san';
import '../review/review.css';
import './analysis.css';

export function AnalysisScreen() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const load = useBoard((s) => s.load);
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  const version = useBoard((s) => s.version);
  const orientation = useBoard((s) => s.orientation);
  const source = useBoard((s) => s.source);
  const headers = useBoard((s) => s.headers);
  const history = useBoard((s) => s.history);
  const { pinned, hover, clear: leavePreview } = usePreview();
  const { mode: tab, set: setMode } = useMode();
  const goto = useBoard((s) => s.goto);
  const playMove = useBoard((s) => s.play);
  const remove = useBoard((s) => s.remove);
  const flip = useBoard((s) => s.flip);
  const setShapes = useBoard((s) => s.setShapes);
  const view = useView();
  const practice = usePractice();
  const soundOn = useApp((s) => s.settings?.sound ?? true);
  const engineReady = useApp((s) => s.engine?.state === 'ready');
  const [editing, setEditing] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  const [promo, setPromo] = useState<{ from: string; to: string }>();
  const [hoverMove, setHoverMove] = useState<string>();

  // Open a game from Review: /analysis?game=<id>&ply=<n>[&line=<uci,…>&at=<k>]
  useEffect(() => {
    const gameId = params.get('game');
    if (!gameId) return;
    const ply = Number(params.get('ply') ?? '0');
    const line = (params.get('line') ?? '').split(',').filter(Boolean);
    const at = Number(params.get('at') ?? line.length);
    void (async () => {
      const game = await db.games.get(gameId);
      if (!game) return;
      const plies = await db.plies.where('gameId').equals(gameId).sortBy('index');
      const t = createTree(game.initialFen);
      let p: Path = [];
      const mainline: Path[] = [[]];
      for (const pl of plies) {
        const next = addMove(t, p, pl.uci);
        if (!next) break;
        p = next;
        mainline.push(p);
      }
      // A line tried in Review comes along as a variation from its branch point.
      let path = mainline[Math.min(ply, mainline.length - 1)] ?? [];
      const linePaths: Path[] = [];
      for (const uci of line) {
        const next = addMove(t, path, uci);
        if (!next) break;
        path = next;
        linePaths.push(next);
      }
      if (linePaths.length) path = linePaths[Math.max(0, Math.min(at, linePaths.length) - 1)]!;
      load(t, {
        headers: { ...game.headers },
        source: { kind: 'game', gameId, title: `${game.white.name} – ${game.black.name}` },
        path,
        orientation: game.myColor === 'b' ? 'black' : 'white',
      });
      // Play it on against Stockfish, from "You".
      const play = params.get('play');
      usePractice.getState().set(play ? { active: true, side: game.myColor ?? 'w', elo: play === 'full' ? null : Number(play), goal: 'win', thinking: false } : { active: false });
      setParams({}, { replace: true });
    })();
  }, [params, load, setParams]);

  const node = nodeAt(root, path) ?? root;
  const fen = node.fen;
  const pos = useMemo(() => tryPositionFromFen(fen), [fen]);
  const turn: 'white' | 'black' = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const engineTurn = practice.active && (turn === 'white' ? 'w' : 'b') !== practice.side;
  const gameOver = !!pos && (pos.isEnd() || pos.isInsufficientMaterial());

  // Everything that could give the game away is off during practice.
  const session = usePractise((s) => s.session);
  const practising = useMemo(() => practiseView(session), [session]);
  const mode = practice.active ? 'explore' : practising ? 'practise' : tab;
  const exploring = mode === 'explore' && !practice.active;
  const live = useLiveEngine(fen, exploring && view.engine && engineReady, view.lines, view.depthCap);
  const threat = useThreat(fen, exploring && view.threat && engineReady);
  const explorer = useExplorer(fen, view.explorerDb, view, exploring && view.explorer && !view.myGames);
  const myGames = useMyGames(fen, view.myTime, exploring && view.explorer && view.myGames);
  const tb = useTablebase(fen, exploring && view.tablebase);

  // A previewed line shows on the board; the tree and the engine stay where they are.
  const shown = useShown(mode === 'understand');
  const { preview, move: shownMove, subject, comparing } = shown;
  const boardFen = practising?.fen ?? shown.fen;
  const boardPos = useMemo(() => tryPositionFromFen(boardFen), [boardFen]);

  const engine = useExplainEngine();
  const comparison = useComparison(comparing, engine);
  const compared = comparing && subject?.fen === comparing.fen ? comparison.results[subject.uci] : undefined;
  const graph = useLineGraph(engine, view.lineGraph && mode !== 'practise' && !practice.active && !comparing);
  const explanation = useExplanation(shown.subjectFen, subject, mode === 'understand' && !comparing ? engine : undefined);
  const explained = explanation.status === 'ready' ? explanation : undefined;

  // Sounds.
  const lastKey = useRef(path.join('/'));
  useEffect(() => {
    const key = path.join('/');
    if (key === lastKey.current) return;
    lastKey.current = key;
    if (!soundOn || !node.san) return;
    playSound(moveSound(node.san));
  }, [path, node, soundOn]);

  // Practice: the engine replies.
  useEffect(() => {
    if (!practice.active || !engineTurn || gameOver) return;
    let alive = true;
    practice.set({ thinking: true });
    const t = setTimeout(() => {
      void window.margin.engine
        .play({ fen, elo: practice.elo, movetimeMs: practice.elo === null ? 1500 : 700 })
        .then((uci) => {
          const s = useBoard.getState();
          // Only play if the user hasn't moved on in the meantime.
          if (alive && uci && nodeAt(s.root, s.path)?.fen === fen) playMove(uci);
        })
        .finally(() => usePractice.getState().set({ thinking: false }));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practice.active, engineTurn, fen, gameOver, practice.elo]);

  const playOn = useCallback(
    (uci: string) => (usePractise.getState().session ? usePractise.getState().play(uci, engine) : playHere(uci, shown)),
    [engine, shown],
  );
  const onMove = useCallback(
    (from: Key, to: Key) => {
      const piece = boardPos?.board.get(squareIdx(from));
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) {
        setPromo({ from, to });
        return;
      }
      playOn(`${from}${to}`);
    },
    [boardPos, playOn],
  );

  const movable = useMemo(() => {
    if (!boardPos || boardPos.isEnd() || boardPos.isInsufficientMaterial() || engineTurn || editing || hover || (practising && !practising.open)) return undefined;
    return { color: boardPos.turn, dests: chessgroundDests(boardPos) as Map<Key, Key[]>, onMove };
  }, [boardPos, engineTurn, editing, hover, onMove, practising]);

  const closer = useCloser(boardFen, view, !practising && !practice.active && !comparing && !hover);

  const shapes = useMemo<DrawShape[]>(() => {
    const closerMarks = closerShapes(closer) as DrawShape[];
    // A picked piece has the board to itself.
    if (closer.inspection) return closerMarks;
    const out: DrawShape[] = closerMarks;
    if (practising) {
      const e = practising.session.explanation;
      return e ? ideaShapes(e.facts, e, e.before, e.after, orientation) : out;
    }
    if (comparing && !hover && boardFen === comparing.fen) return comparing.moves.map((u) => ({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: 'line2' }));
    if (comparing) return compared && !hover ? ideaShapes(compared.facts, compared, compared.before, compared.after, orientation) : out;
    if (mode === 'understand') return explained?.move && !hover ? [...out, ...ideaShapes(explained.move.facts, explained.move, explained.move.before, explained.move.after, orientation)] : out;
    if (preview) return out;
    if (view.arrows && view.engine && live && !practice.active && live.fen === fen) {
      const ls = live.lines;
      ls.slice(1, 3).forEach((l, i) => l.pvUci[0] && out.push({ orig: l.pvUci[0].slice(0, 2) as Key, dest: l.pvUci[0].slice(2, 4) as Key, brush: i === 0 ? 'line2' : 'line3' }));
      if (ls[0]?.pvUci[0]) out.push(moveArrow(ls[0].pvUci[0], orientation));
    }
    if (view.threat && threat.line?.pvUci[0] && !practice.active) {
      const u = threat.line.pvUci[0];
      out.push({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: 'threat' });
    }
    if (hoverMove) out.push({ orig: hoverMove.slice(0, 2) as Key, dest: hoverMove.slice(2, 4) as Key, brush: 'explorer' });
    return out;
  }, [view.arrows, view.engine, view.threat, live, fen, orientation, threat.line, hoverMove, practice.active, mode, explained, hover, preview, comparing, compared, boardFen, practising, closer]);

  const userShapes = useMemo<DrawShape[]>(
    () => (preview || practising ? [] : (node.shapes ?? []).map((s) => ({ orig: s.orig as Key, dest: s.dest as Key | undefined, brush: s.color }))),
    [node, preview, practising],
  );
  const lastUci = practising ? practising.lastUci : (shownMove?.uci ?? node.uci);
  const lastMove = useMemo<[string, string] | undefined>(() => (lastUci ? [lastUci.slice(0, 2), lastUci.slice(2, 4)] : undefined), [lastUci]);
  const onUserShapes = useCallback(
    (s: DrawShape[]) => {
      const { pinned: p, hover: h } = usePreview.getState();
      if (p || h || usePractise.getState().session) return;
      const mapped: Shape[] = s
        .filter((x) => ['green', 'red', 'blue', 'yellow'].includes(x.brush ?? ''))
        .map((x) => ({ orig: x.orig, dest: x.dest, color: x.brush as Shape['color'] }));
      const before = JSON.stringify(nodeAt(useBoard.getState().root, useBoard.getState().path)?.shapes ?? []);
      if (JSON.stringify(mapped) !== before) setShapes(mapped);
    },
    [setShapes],
  );

  const onSelect = useCallback((square: Key) => inspectAt(boardFen, square), [boardFen]);

  const stepBack = useCallback(() => {
    const pr = usePractice.getState();
    undoStep(pr.active ? pr.side : undefined);
  }, []);

  const best = mode === 'understand' ? explained?.position.lines[0]?.pvUci[0] : live?.fen === fen ? live.lines[0]?.pvUci[0] : undefined;

  // Keyboard.
  useEffect(() => {
    if (editing) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]')) return;
      const pr = usePractise.getState();
      if (pr.session) {
        // The board's own keys would show the moves being practised.
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'Escape') pr.stop();
        else if (e.key === 'f') pr.flip();
        else if (e.key === 'Enter' && !t.closest('button, select')) (pr.session.phase === 'wrong' ? pr.retry : pr.next)();
        else return;
        e.preventDefault();
        return;
      }
      const s = useBoard.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else stepBack();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const p = usePreview.getState();
      if (p.pinned && ['ArrowLeft', 'ArrowRight', 'Escape', 'Enter', ' '].includes(e.key)) {
        // A focused button keeps its own Enter and space.
        if ((e.key === 'Enter' || e.key === ' ') && t.closest('button, select')) return;
        e.preventDefault();
        if (e.key === 'ArrowLeft') p.step(-1);
        else if (e.key === 'ArrowRight') p.step(1);
        else if (e.key === 'Escape') p.clear();
        else if (e.key === 'Enter') keepPreview();
        return;
      }
      const n = nodeAt(s.root, s.path);
      if (e.key === 'ArrowLeft') s.goto(s.path.slice(0, -1));
      else if (e.key === 'ArrowRight') {
        if (n?.children[0]) s.goto([...s.path, n.children[0].id]);
      }
      else if (e.key === 'Home') s.goto([]);
      else if (e.key === 'End') s.goto(mainlinePath(s.root, s.path));
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        // Switch between sibling variations.
        const parent = nodeAt(s.root, s.path.slice(0, -1));
        if (!parent || !s.path.length) return;
        const i = parent.children.findIndex((c) => c.id === s.path[s.path.length - 1]);
        const j = i + (e.key === 'ArrowUp' ? -1 : 1);
        const sib = parent.children[j];
        if (sib) s.goto([...s.path.slice(0, -1), sib.id]);
      } else if (e.key === 'f') s.flip();
      else if (e.key === 'w' && !usePractice.getState().active) setMode(useMode.getState().mode === 'understand' ? 'explore' : 'understand');
      else if (e.key === 'e') useView.getState().set({ engine: !useView.getState().engine });
      else if (e.key === 'x') useView.getState().set({ threat: !useView.getState().threat });
      else if (e.key === 'i') useView.getState().set({ inspect: !useView.getState().inspect });
      else if (e.key === 'b') s.toggleBookmark();
      else if (e.key === ' ') {
        if (best) s.play(best);
      } else if (e.key === 'Backspace' || e.key === 'Delete') s.remove();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, best, stepBack, setMode]);

  const opening = useMemo(() => {
    let o: { eco: string; name: string } | undefined;
    for (const n of nodesOn(root, path)) o = openingAt(fenKey(n.fen)) ?? o;
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, path, version]);

  const startPractice = (on: boolean) => {
    leavePreview();
    practice.set({ active: on, side: turn === 'white' ? 'w' : 'b' });
  };

  // A practised move sounds like any other.
  useEffect(() => {
    const at = practising?.session.played && practising.fen;
    if (!at || !soundOn) return;
    const after = tryPositionFromFen(at);
    playSound(after?.isCheckmate() ? 'end' : after?.isCheck() ? 'check' : 'move');
  }, [practising?.session.played, practising?.fen, soundOn]);

  const boardSide = practising?.session.orientation ?? orientation;
  const played = practice.active ? goalResult(fen, practice.side, practice.goal) : undefined;

  // The bar follows the position the engine is looking at, and holds still while the next answer is on its way.
  const atCompared = comparing && shown.subjectFen === comparing.fen ? Object.values(comparison.results)[0]?.before : compared?.after;
  const barLine = comparing ? atCompared?.lines[0] : mode === 'understand' ? explained?.position.lines[0] : live?.fen === fen ? live.lines[0] : undefined;
  const lastBar = useRef<EngineLine>(undefined);
  if (barLine) lastBar.current = barLine;
  const bar = barLine ?? (mode === 'understand' ? lastBar.current : undefined);
  const win = bar ? evalWinWhite({ lines: [bar] } as never) : undefined;

  const title =
    source.kind === 'chapter' ? source.title ?? 'Study' : source.kind === 'game' ? source.title ?? 'Game' : 'Analysis board';

  if (editing) {
    return (
      <div className="analysis">
        <BoardEditor
          initialFen={fen}
          orientation={orientation}
          onCancel={() => setEditing(false)}
          onDone={(f) => {
            practice.set({ active: false });
            load(createTree(f), { source: { kind: 'scratch' } });
            setEditing(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className={`analysis ${sidebar ? 'with-sidebar' : ''}`}>
      {sidebar && <StudiesSidebar onClose={() => setSidebar(false)} />}
      <div className="an-main">
        <header className="review-head an-head">
          <div className="review-title">
            <h1 className="serif review-players">
              {!sidebar && (
                <button className="an-sidebar-btn t-3" onClick={() => setSidebar(true)} title="Show studies">
                  Studies
                </button>
              )}
              {title}
            </h1>
            <p className="review-meta t-3">{practising ? 'Practising' : opening ? `${opening.eco} ${opening.name}` : fen === INITIAL_FEN ? 'Starting position' : 'Position not in the openings book'}</p>
          </div>
          <div className="review-actions">
            {source.kind === 'game' && source.gameId && (
              <Button variant="quiet" onClick={() => navigate(`/game/${encodeURIComponent(source.gameId!)}?ply=${mainlinePly(root, path)}`)} title="Back to this game's review">
                Back to review
              </Button>
            )}
            <Button variant="quiet" onClick={() => (load(createTree(), { source: { kind: 'scratch' } }), practice.set({ active: false }))}>
              New board
            </Button>
            <Button variant="quiet" onClick={() => setEditing(true)}>
              Set up position
            </Button>
            <Button variant="quiet" onClick={() => setLoadOpen(true)}>
              Load FEN or PGN
            </Button>
            <Button
              variant="quiet"
              onClick={() =>
                void window.margin.app.saveFile({
                  defaultName: `${title.replace(/[^\w.-]+/g, '_')}.pgn`,
                  content: treeToPgn(root, headers, knownEval),
                  filters: [{ name: 'PGN', extensions: ['pgn'] }],
                })
              }
            >
              Export PGN
            </Button>
          </div>
        </header>

        <div className="review-top an-top">
          {view.evalBar ? <AnalysisEvalBar win={practice.active || practising ? undefined : win} line={practice.active || practising ? undefined : bar} orientation={boardSide} /> : <span />}
          <div className={`board-col ${preview ? 'is-exploring' : ''}`}>
            <div className="player-line t-3">
              {practising ? (
                <span>{practising.task}</span>
              ) : shownMove ? (
                <span className="pv-label">
                  Preview <span className="mono t-2">{numbered(shownMove.fenBefore, shownMove.san)}</span>
                </span>
              ) : (
                <span>
                  {turn === 'white' ? 'White to move' : 'Black to move'}
                  {gameOver ? ' · game over' : ''}
                </span>
              )}
              <span className="pv-actions">
                {practising ? null : pinned ? (
                  <>
                    <button className="pv-act" onClick={keepPreview} title="Add these moves to the analysis (Enter)">
                      Keep line
                    </button>
                    <button className="pv-act" onClick={leavePreview} title="Leave the preview (Esc)">
                      Back
                    </button>
                  </>
                ) : (
                  <>
                    <button className="pv-icon" onClick={stepBack} disabled={!history.past.length} title="Undo (⌘Z)" aria-label="Undo">
                      <IconUndo />
                    </button>
                    <button className="pv-icon" onClick={() => useBoard.getState().redo()} disabled={!history.future.length} title="Redo (⇧⌘Z)" aria-label="Redo">
                      <IconRedo />
                    </button>
                  </>
                )}
              </span>
            </div>
            <div className="an-board-wrap review-board">
              <Board
                fen={boardFen}
                orientation={boardSide}
                lastMove={lastMove}
                check={boardPos?.isCheck()}
                shapes={shapes}
                movable={movable}
                userShapes={userShapes}
                onUserShapes={onUserShapes}
                onSelect={view.inspect ? onSelect : undefined}
                coordinates={view.coordinates}
                key={view.coordinates ? 'c' : 'n'}
              />
              {promo && (
                <PromotionPicker
                  color={boardPos?.turn ?? turn}
                  onPick={(r) => {
                    playOn(`${promo.from}${promo.to}${r}`);
                    setPromo(undefined);
                  }}
                  onCancel={() => setPromo(undefined)}
                />
              )}
            </div>
            <div className="an-controls">
              {!practising && (
                <>
                  <button className="an-ctl" onClick={() => goto([])} title="Start (Home)" aria-label="Start">
                    <IconFirst />
                  </button>
                  <button className="an-ctl" onClick={() => goto(path.slice(0, -1))} title="Back (←)" aria-label="Back">
                    <IconPrev />
                  </button>
                  <button className="an-ctl" onClick={() => node.children[0] && goto([...path, node.children[0].id])} title="Forward (→)" aria-label="Forward">
                    <IconNext />
                  </button>
                  <button className="an-ctl" onClick={() => goto(mainlinePath(root, path))} title="End (End)" aria-label="End">
                    <IconLast />
                  </button>
                </>
              )}
              <button className="an-ctl" onClick={practising ? usePractise.getState().flip : flip} title="Flip board (f)" aria-label="Flip board">
                <IconFlip />
              </button>
              {!practising && (
                <button className="an-ctl" onClick={() => remove()} disabled={!path.length} title="Delete this move and what follows (Delete)" aria-label="Delete move">
                  <IconTrash />
                </button>
              )}
              {closer.inspection ? (
                <div className="cl" role="status">
                  <p>
                    <span className="mono">{closer.inspection.name}</span> {closer.inspection.verdict}
                  </p>
                  <p className="t-3">{touchText(closer.inspection)}</p>
                </div>
              ) : (
                closer.highlights && (
                  <div className="cl t-2" role="status">
                    <p>{closer.highlights.text}</p>
                  </div>
                )
              )}
              {practice.active && (
                <span className="an-practice">
                  <span className="t-2">
                    {played ?? (
                      <>
                        You play {practice.side === 'w' ? 'White' : 'Black'} · Stockfish {practice.elo ?? 'full strength'}
                        {practice.goal === 'none' ? '' : practice.goal === 'win' ? ' · to win' : ' · to hold'}
                        {practice.thinking ? ' · thinking' : ''}
                      </>
                    )}
                  </span>
                  <Button size="sm" onClick={() => startPractice(false)}>
                    Stop
                  </Button>
                </span>
              )}
            </div>
          </div>
          <div className="an-side">
            {!practice.active && !practising && (
              <div className="an-tabs">
                <Tabs
                  items={[
                    { id: 'explore', label: 'Explore' },
                    { id: 'understand', label: 'Understand' },
                    { id: 'practise', label: 'Practise' },
                  ]}
                  value={mode}
                  onChange={setMode}
                />
                <ViewMenu />
              </div>
            )}
            {practising ? (
              <PractiseNote view={practising} engine={engine} />
            ) : mode === 'practise' ? (
              <PractiseSetup engineReady={engineReady} gameOver={gameOver} onPlay={() => startPractice(true)} />
            ) : comparing ? (
              <ComparePanel set={comparing} comparison={comparison} boardFen={shown.subjectFen} current={shown.comparedMove} />
            ) : (
              mode === 'understand' && <UnderstandPanel title={shown.title} fen={shown.subjectFen} explanation={explanation} {...shown.from} before={shown.before} onCompare={() => explained?.move && startCompare(explained.move, shown)} />
            )}
            {view.engine && exploring && engineReady && (
              <EnginePanel
                ev={live && live.fen === fen ? live : undefined}
                fen={fen}
                threat={view.threat ? { text: threat.line && threat.fen ? `${numberedLine(threat.fen, threat.line.pvUci, 4)} (${formatEval(threat.line)})` : undefined, unavailable: threat.unavailable } : undefined}
              />
            )}
            {graph && <LineGraph graph={graph} onJump={goto} />}
            {!practising && view.bookmarks && <Bookmarks />}
            {!practising && (
              <section className="ap-section ap-tree">
                <MoveTree />
              </section>
            )}
            {mode === 'explore' && <AnnotationPanel />}
            {view.tablebase && exploring && tb !== undefined && pieceCount(fen) <= 7 && <TablebasePanel data={tb} fen={fen} />}
            {view.explorer && exploring && <ExplorerPanel data={explorer} mine={myGames} onHover={setHoverMove} onOpenGame={(id, ply) => setParams({ game: id, ply: String(ply) })} />}
            {!practising && (
              <p className="side-keys t-3 an-keys">
                <span>
                  <Kbd>←</Kbd> <Kbd>→</Kbd> moves
                </span>
                <span>
                  <Kbd>↑</Kbd> <Kbd>↓</Kbd> variations
                </span>
                <span>
                  <Kbd>space</Kbd> best move
                </span>
                <span>
                  <Kbd>w</Kbd> why
                </span>
              </p>
            )}
          </div>
        </div>
      </div>
      <LoadSheet open={loadOpen} onClose={() => setLoadOpen(false)} />
    </div>
  );
}

/** How many main-line moves `path` follows before leaving it. */
function mainlinePly(root: TreeNode, path: Path): number {
  let n = root;
  let i = 0;
  for (const id of path) {
    if (n.children[0]?.id !== id) break;
    n = n.children[0];
    i++;
  }
  return i;
}

function squareIdx(k: string): number {
  return k.charCodeAt(0) - 97 + (Number(k[1]) - 1) * 8;
}

function AnalysisEvalBar({ win, line, orientation }: { win?: number; line?: EngineLine; orientation: 'white' | 'black' }) {
  const w = win ?? 50;
  const mate = line?.mateWhite;
  const cp = line?.cpWhite ?? 0;
  const pawns = useTween(mate !== undefined ? 0 : Math.max(-99, Math.min(99, cp / 100)), 500);
  const whiteAhead = mate !== undefined ? mate > 0 : cp >= 0;
  const label = win === undefined ? '' : mate !== undefined ? `M${Math.abs(mate)}` : Math.abs(pawns).toFixed(1);
  return (
    <div className={`evalbar ${orientation === 'black' ? 'is-flipped' : ''}`} title={line ? `Evaluation ${formatEval(line)}` : 'Evaluation'}>
      <div className="evalbar-white" style={{ transform: `scaleY(${w / 100})` }} />
      <span className={`evalbar-text mono ${whiteAhead ? 'at-white' : 'at-black'}`}>{label}</span>
    </div>
  );
}

function LoadSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const load = useBoard((s) => s.load);
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const navigate = useNavigate();
  const submit = () => {
    const t = text.trim();
    const fenLike = /^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s|$)/.test(t);
    if (fenLike) {
      const parts = t.split(/\s+/);
      const full = [parts[0], parts[1] ?? 'w', parts[2] ?? '-', parts[3] ?? '-', parts[4] ?? '0', parts[5] ?? '1'].join(' ');
      if (!tryPositionFromFen(full)) {
        setError('That FEN is not a legal position.');
        return;
      }
      load(createTree(full), { source: { kind: 'scratch' } });
    } else {
      const imported = pgnToTree(t);
      if (!imported || !imported.root.children.length) {
        setError('Could not read any moves from that PGN.');
        return;
      }
      load(imported.root, {
        headers: imported.headers,
        source: { kind: 'scratch', title: playersTitle(imported.headers) },
        path: [],
      });
    }
    setText('');
    setError(undefined);
    onClose();
    navigate('/analysis');
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Load a position or game"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!text.trim()} onClick={submit}>
            Load
          </Button>
        </>
      }
    >
      <textarea
        className="pgn-input mono selectable"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'Paste a FEN, for example\nr1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3\n\nor a PGN with variations and comments.'}
        spellCheck={false}
      />
      <p className={`t-3 pgn-hint ${error ? 'is-error' : ''}`}>{error ?? 'PGN variations, comments, symbols and drawn arrows are kept.'}</p>
    </Sheet>
  );
}
