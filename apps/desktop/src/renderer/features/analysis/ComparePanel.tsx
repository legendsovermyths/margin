import { sanOfUci } from '@margin/core/chess/position';
import { formatEval } from '@margin/core/maths/winprob';
import { IconClose } from '../../design/icons';
import { LineMoves } from './LineMoves';
import { MAX_COMPARED, useBoard, useCompare, usePreview, type CompareSet } from './store';
import type { ComparisonState } from './useComparison';

/** Plies of each line that "Keep lines" adds. */
const KEEP_PLIES = 6;

/** Moves from one position side by side: what each does, the reply that tests it, and how they rank. */
export function ComparePanel({
  set,
  comparison: { results, failed, comparison, nodes },
  boardFen,
  current,
}: {
  set: CompareSet;
  comparison: ComparisonState;
  boardFen: string;
  /** The compared position's move that is on the board. */
  current?: string;
}) {
  const { add, drop, close } = useCompare();
  const pin = usePreview((s) => s.pin);
  const goto = useBoard((s) => s.goto);
  const addLines = useBoard((s) => s.addLines);
  const full = set.moves.length >= MAX_COMPARED;
  const other = current && !set.moves.includes(current) ? current : undefined;
  const lineFrom = (uci: string) => [...set.prefix, uci, ...(results[uci]?.after.lines[0]?.pvUci ?? []).slice(0, 13)];
  const show = (uci: string, plies: number) => pin({ base: set.base, ucis: lineFrom(uci), at: set.prefix.length + plies });
  const showPosition = () => {
    goto(set.base);
    usePreview.getState().clear();
    if (set.prefix.length) pin({ base: set.base, ucis: set.prefix, at: set.prefix.length });
  };

  return (
    <section className="ap-section cmp">
      <header className="un-head">
        <h3 className="serif un-move">Compare</h3>
        {nodes && <span className="ap-meta t-3">{nodes >= 1e6 ? `${nodes / 1e6}M` : `${nodes / 1e3}k`} positions each</span>}
        <button className="pv-act un-compare" onClick={close}>
          Done
        </button>
      </header>
      <p className={`cmp-verdict ${comparison ? '' : 't-3'}`} aria-live="polite">
        {comparison ? comparison.verdict : failed ? 'One of these moves could not be analysed' : set.moves.length < 2 ? 'Add a move to compare with' : 'Working it out'}
      </p>
      <div className="cmp-moves">
        {set.moves.map((uci, i) => {
          const r = results[uci];
          const end = comparison?.moves[i];
          const name = sanOfUci(set.fen, uci);
          return (
            <div key={uci} className={`cmp-move ${uci === current ? 'is-current' : ''}`}>
              <div className="cmp-row">
                <button className="cmp-name serif" onClick={() => show(uci, 1)} title="Show on the board">
                  {name}
                </button>
                <button className="cmp-drop" onClick={() => drop(uci)} title={`Remove ${name}`} aria-label={`Remove ${name}`}>
                  <IconClose />
                </button>
                <span className="cmp-eval mono">{r ? formatEval(r.after.lines[0]) : ''}</span>
              </div>
              {r && <p className="cmp-text t-2 selectable">{r.brief}</p>}
              {r && !r.after.terminal && (
                <div className="cmp-line">
                  <LineMoves fen={r.fenAfter} pv={r.after.lines[0]?.pvUci ?? []} base={set.base} prefix={[...set.prefix, uci]} />
                </div>
              )}
              {!!end?.notes.length && (
                <button className="cmp-end" onClick={() => show(uci, end.endPly)} title="Show the end of this line">
                  By the end of this line: {end.notes.join(' · ')}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <footer className="cmp-foot t-3">
        {other ? (
          full ? (
            <span>Remove a move to add {sanOfUci(set.fen, other)}</span>
          ) : (
            <button className="pv-act" onClick={() => add(other)}>
              Add {sanOfUci(set.fen, other)}
            </button>
          )
        ) : full ? null : boardFen === set.fen ? (
          <span>Play a move on the board to add it</span>
        ) : (
          <button className="pv-act" onClick={showPosition}>
            Add another move
          </button>
        )}
        {comparison && (
          <button className="pv-act" onClick={() => addLines(set.base, set.moves.map((m) => lineFrom(m).slice(0, set.prefix.length + KEEP_PLIES)))} title="Add every line to the analysis as a variation">
            Keep lines
          </button>
        )}
      </footer>
    </section>
  );
}
