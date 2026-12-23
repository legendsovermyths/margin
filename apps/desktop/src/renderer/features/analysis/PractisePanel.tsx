import type { ReactNode } from 'react';
import type { ExplainEngine } from '@margin/app/analysis/explain';
import { PLAY_GOALS, boardFind, boardRecall, practiseSummary, startDue, usePractise, verdictText, type PlayGoal, type PractiseView } from '@margin/app/analysis/practise';
import { nodeAt } from '@margin/core/analysis/tree';
import { Button, ProgressLine } from '../../design/components';
import { useBoard, usePractice } from './store';
import { useDue } from './practiseStorage';

const ELO_CHOICES: (number | null)[] = [1320, 1500, 1800, 2100, 2400, 2700, null];

function Way({ title, children, action, extra }: { title: string; children: ReactNode; action: ReactNode; extra?: ReactNode }) {
  return (
    <div className="pr-way">
      <div className="pr-way-text">
        <h3 className="pr-way-title">{title}</h3>
        <p className="t-2">{children}</p>
        {extra}
      </div>
      {action}
    </div>
  );
}

const positions = (n: number) => (n === 1 ? '1 position' : `${n} positions`);

/** The ways to practise from the board. */
export function PractiseSetup({ engineReady, gameOver, onPlay }: { engineReady: boolean; gameOver: boolean; onPlay(): void }) {
  const { root, path, source, orientation } = useBoard();
  const { elo, goal, set } = usePractice();
  const start = usePractise((s) => s.start);
  const due = useDue().total;
  const recall = boardRecall(root, source, orientation);
  const turn = (nodeAt(root, path) ?? root).fen.split(' ')[1] === 'b' ? 'Black' : 'White';
  const side = orientation === 'white' ? 'White' : 'Black';
  return (
    <section className="ap-section pr">
      {due > 0 && (
        <Way title={`${positions(due)} to practise again`} action={<Button size="sm" onClick={() => void startDue()}>Practise</Button>}>
          You missed {due === 1 ? 'it' : 'them'} before, and {due === 1 ? 'it is' : 'they are'} back.
        </Way>
      )}
      <Way title="Find the move" action={<Button size="sm" disabled={!engineReady || gameOver} onClick={() => start(boardFind(root, path, source, orientation))}>Start</Button>}>
        {gameOver ? 'The game is over here.' : `Find a good move for ${turn}. Any sound move counts.`}
      </Way>
      <Way title="Recall the lines" action={<Button size="sm" disabled={!recall.length} onClick={() => start(recall)}>Start</Button>}>
        {recall.length
          ? `Play ${side}'s ${recall.length === 1 ? 'move' : `${recall.length} moves`} from memory, against every reply here. Flip the board for the other side.`
          : `There are no moves for ${side} on this board yet.`}
      </Way>
      <Way
        title="Play it out"
        action={<Button size="sm" disabled={!engineReady || gameOver} onClick={onPlay}>Play</Button>}
        extra={
          <span className="pr-options">
            <select className="an-select" value={elo ?? 'max'} onChange={(e) => set({ elo: e.target.value === 'max' ? null : Number(e.target.value) })} aria-label="Engine strength">
              {ELO_CHOICES.map((e) => (
                <option key={e ?? 'max'} value={e ?? 'max'}>
                  {e ? `Elo ${e}` : 'Full strength'}
                </option>
              ))}
            </select>
            <select className="an-select" value={goal} onChange={(e) => set({ goal: e.target.value as PlayGoal })} aria-label="Goal">
              {PLAY_GOALS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </span>
        }
      >
        Play {turn} against Stockfish from here.
      </Way>
      {source.kind !== 'chapter' && <p className="t-3 pr-hint">Save the board as a study, and positions you miss come back for practice.</p>}
    </section>
  );
}

/** A practice session: the task, what became of your move, and what to do next. */
export function PractiseNote({ view, engine }: { view: PractiseView; engine: ExplainEngine | undefined }) {
  const { session: s, task, progress } = view;
  const { start, retry, show, next, stop } = usePractise();
  const verdict = verdictText(s);
  if (s.phase === 'finished') {
    return (
      <section className="ap-section pr-note" aria-live="polite">
        <h3 className="serif un-move">Done</h3>
        <p className="un-text">{practiseSummary(s)}</p>
        <div className="pr-actions">
          <Button size="sm" variant="primary" onClick={stop}>
            Back to the board
          </Button>
          {s.misses.length > 0 && (
            <Button size="sm" onClick={() => start(s.misses)}>
              Practise the {s.misses.length === 1 ? 'miss' : `${s.misses.length} misses`} again
            </Button>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className="ap-section pr-note" aria-live="polite">
      <header className="un-head">
        <h3 className="serif un-move">{verdict ?? task}</h3>
        {progress && <span className="mono t-3 pr-progress">{progress}</span>}
      </header>
      {s.items.length > 1 && <ProgressLine value={s.at / s.items.length} />}
      {s.message ? <p className="un-text selectable">{s.message}</p> : <p className="t-3 un-text">{s.phase === 'checking' ? 'Checking it' : s.phase === 'ask' ? 'Play it on the board' : ''}</p>}
      <div className="pr-actions">
        {s.phase === 'wrong' && (
          <Button size="sm" variant="primary" onClick={retry} title="Try again (Enter)">
            Try again
          </Button>
        )}
        {(s.phase === 'shown' || (s.phase === 'right' && (view.item.kind === 'find' || s.message))) && (
          <Button size="sm" variant="primary" onClick={next} title="Go on (Enter)">
            {s.items.length === 1 ? 'Done' : s.at + 1 < s.items.length ? 'Next' : 'Finish'}
          </Button>
        )}
        {(s.phase === 'ask' || s.phase === 'wrong') && (
          <Button size="sm" onClick={() => show(engine)}>
            Show the move
          </Button>
        )}
        {!(s.items.length === 1 && (s.phase === 'right' || s.phase === 'shown')) && (
          <Button size="sm" variant="quiet" onClick={stop} title="Stop practising (Esc)">
            Stop
          </Button>
        )}
      </div>
    </section>
  );
}
