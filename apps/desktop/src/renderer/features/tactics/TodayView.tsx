import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { slotLabel } from '@margin/core/trainer/daily';
import type { DailySlot } from '@margin/core/trainer/puzzles';
import type { Today } from '@margin/app/trainer/daily';
import { Button, Kbd, ProgressLine } from '../../design/components';
import { PuzzleBoard, PuzzlePanel, sideLine, usePuzzleKeys } from './PuzzleView';
import { daily, useTrainerConfig } from './store';
import { usePuzzle } from './usePuzzle';

/** Today's training: one button to start, 15–20 minutes, then what came of it. */
export function TodayView({ onPractice }: { onPractice(): void }) {
  // Read again when you come back to the window: it may be another day.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const again = () => setVisit((v) => v + 1);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, []);
  const today = useLiveQuery(() => daily.today(), [visit]);
  const { state, session } = usePuzzle();
  const [slot, setSlot] = useState<DailySlot>();
  /** The length chosen on the card; a session already begun keeps its own. */
  const [short, setShort] = useState<boolean>();
  const isShort = short ?? today?.short ?? false;

  const go = useCallback(
    async (o: { short: boolean; stretch?: boolean }) => {
      session.setLoading();
      const pick = await daily.next(o).catch((e: Error) => {
        console.error('[tactics]', e.message);
        return null;
      });
      setSlot(pick?.opts.daily?.slot);
      if (pick) session.start(pick.puzzle, pick.opts);
      else session.reset();
    },
    [session],
  );
  const start = (o: { short: boolean; stretch?: boolean }) => {
    setShort(o.short);
    void go(o);
  };
  const next = useCallback(() => {
    if (today && (state.puzzle || !today.finished)) void go({ short: isShort });
  }, [today, state.puzzle, go, isShort]);
  usePuzzleKeys(state, session, next);

  const p = state.puzzle;
  return (
    <div className="tt-train">
      <div className="board-col tt-board">
        <div className="player-line t-2">{p ? sideLine(state) : ' '}</div>
        <PuzzleBoard state={state} session={session} />
      </div>
      <aside className="tt-side">
        {p ? (
          <>
            <div className="tt-session">
              <ProgressLine value={today?.progress ?? 0} />
              <p className="t-2 tt-slot">{slot && slotLabel(slot, p.source)}</p>
            </div>
            <PuzzlePanel state={state} session={session} onNext={next} quietRating />
          </>
        ) : (
          today && <Card today={today} busy={state.status === 'loading'} onStart={start} onPractice={onPractice} />
        )}
      </aside>
    </div>
  );
}

function Card({ today, busy, onStart, onPractice }: { today: Today; busy: boolean; onStart(o: { short: boolean; stretch?: boolean }): void; onPractice(): void }) {
  const { finished, recap, done, short } = today;
  return (
    <section className="tt-today">
      <header>
        <h2 className="serif tt-today-title">{finished ? 'Done for today' : 'Today’s training'}</h2>
        <p className="t-2">{finished ? recap!.headline : done ? `${done} ${done === 1 ? 'puzzle' : 'puzzles'} done so far` : 'About 16 minutes'}</p>
      </header>
      <ul className="tt-lines">
        {(finished ? recap!.lines : short ? today.shortLines : today.lines).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="tt-actions">
        {!finished ? (
          <>
            <Button variant="primary" disabled={busy} onClick={() => onStart({ short })}>
              {busy ? 'Finding a puzzle' : done ? 'Continue' : 'Start'} <Kbd>n</Kbd>
            </Button>
            {!done && (
              <Button variant="quiet" disabled={busy} onClick={() => onStart({ short: true })}>
                Just 8 minutes
              </Button>
            )}
          </>
        ) : (
          <>
            {short ? (
              <Button disabled={busy} onClick={() => onStart({ short: false })}>
                Keep going
              </Button>
            ) : (
              today.stretch && (
                <Button disabled={busy} onClick={() => onStart({ short: false, stretch: true })}>
                  One harder puzzle
                </Button>
              )
            )}
            <Button variant="quiet" onClick={onPractice}>
              Practise more
            </Button>
          </>
        )}
      </div>
      <Week today={today} />
    </section>
  );
}

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The week as seven quiet marks against the goal. Days without training are simply blank. */
function Week({ today }: { today: Today }) {
  const goal = useTrainerConfig((c) => c.weeklyGoal);
  const trained = today.week.filter((d) => d.done).length;
  return (
    <div className="tt-week">
      <div className="tt-week-days" aria-hidden>
        {today.week.map((d, i) => (
          <span key={d.day} className={`tt-day ${d.done ? 'is-done' : ''} ${d.today ? 'is-today' : ''}`}>
            {DAYS[i]}
          </span>
        ))}
      </div>
      <p className="t-3">{trained >= goal ? `${trained} days this week, goal reached` : `${trained} of ${goal} days this week`}</p>
    </div>
  );
}
