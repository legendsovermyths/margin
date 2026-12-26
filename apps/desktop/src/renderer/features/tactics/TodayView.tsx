import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { DailyPick, Today } from '@margin/app/trainer/daily';
import { Button, Kbd, ProgressLine } from '../../design/components';
import { PuzzleBoard, PuzzlePanel, isFinished, sideLine, usePuzzleKeys } from './PuzzleView';
import { daily, useTrainerConfig } from './store';
import { usePuzzle } from './usePuzzle';

/** Today's training: a list chosen for you, one button to start, then what came of it. */
export function TodayView({ onPractice }: { onPractice(): void }) {
  // Read again when you come back to the window: it may be another day.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const again = () => setVisit((v) => v + 1);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, []);
  const today = useLiveQuery(() => daily.today(), [visit]);
  const [choosing, setChoosing] = useState(true);
  const wanting = today?.wanting;
  useEffect(() => {
    void daily
      .visit()
      .catch((e: Error) => console.error('[tactics]', e.message))
      .finally(() => setChoosing(false));
  }, [visit, wanting]);

  const { state, session } = usePuzzle();
  const [pick, setPick] = useState<DailyPick>();
  const isShort = today?.short ?? false;

  const go = useCallback(
    async (o: { short: boolean; stretch?: boolean }) => {
      await session.settled;
      session.setLoading();
      const found = await daily.next(o).catch((e: Error) => {
        console.error('[tactics]', e.message);
        return null;
      });
      setPick(found ?? undefined);
      if (found) session.start(found.puzzle, found.opts);
      else session.reset();
    },
    [session],
  );
  const next = useCallback(() => {
    if (today?.ready && (state.puzzle || !today.finished)) void go({ short: isShort });
  }, [today, state.puzzle, go, isShort]);
  usePuzzleKeys(state, session, next);

  // Back to the puzzle you just left, without asking.
  const arrived = useRef(false);
  useEffect(() => {
    if (!today || arrived.current) return;
    arrived.current = true;
    if (today.resume) void go({ short: today.short });
  }, [today, go]);
  // The puzzle was answered on another device: carry on from there.
  const elsewhere = state.status === 'solving' && !state.failed && !!today?.answered.has(state.puzzle!.id);
  useEffect(() => {
    if (elsewhere) void go({ short: isShort });
  }, [elsewhere, go, isShort]);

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
              <ProgressLine value={today?.total ? today.done / today.total : 0} />
              <div className="tt-session-line t-2">
                <p className="tt-slot">{(isFinished(state) && pick?.why) || pick?.label}</p>
                <p className="tt-position">{pick?.position}</p>
              </div>
            </div>
            <PuzzlePanel state={state} session={session} onNext={next} quietRating />
          </>
        ) : (
          today && <Card today={today} choosing={choosing && !today.ready} busy={state.status === 'loading'} onStart={(o) => void go(o)} onPractice={onPractice} />
        )}
      </aside>
    </div>
  );
}

function Card({ today, choosing, busy, onStart, onPractice }: { today: Today; /** Today's list is being put together. */ choosing: boolean; busy: boolean; onStart(o: { short: boolean; stretch?: boolean }): void; onPractice(): void }) {
  const { finished, recap, done, total, short, started } = today;
  const about = finished ? recap!.headline : !today.ready ? (choosing ? 'Choosing today’s puzzles' : 'Today’s puzzles couldn’t be chosen') : started ? `${done} of ${total} done` : `${total} puzzles, about ${today.minutes[0]} minutes`;
  return (
    <section className="tt-today">
      <header>
        <h2 className="serif tt-today-title">{finished ? 'Done for today' : 'Today’s training'}</h2>
        <p className="t-2">{about}</p>
      </header>
      <ul className="tt-lines">
        {(finished ? recap!.lines : short ? today.shortLines : today.lines).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="tt-actions">
        {!finished ? (
          <>
            <Button variant="primary" disabled={busy || choosing} onClick={() => onStart({ short })}>
              {!today.ready && !choosing ? 'Try again' : started ? 'Continue' : 'Start'} <Kbd>n</Kbd>
            </Button>
            {today.ready && !started && (
              <Button variant="quiet" disabled={busy} onClick={() => onStart({ short: true })}>
                Just {today.minutes[1]} minutes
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
