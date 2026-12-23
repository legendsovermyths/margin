import { sanOfUci } from '@margin/core/chess/position';
import { formatEval } from '@margin/core/maths/winprob';
import { IconClose } from '../../design/icons';
import { LineMoves } from './LineMoves';
import { MAX_COMPARED, useCompare, usePreview, type CompareSet } from './store';
import type { ComparisonState } from '@margin/app/analysis/explain';
import { comparedLine, keepCompared, showCompared } from '@margin/app/analysis/shown';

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
  /** The compared position's move that is on the board, or whose line is. */
  current?: string;
}) {
  const { add, drop, close } = useCompare();
  const pin = usePreview((s) => s.pin);
  const full = set.moves.length >= MAX_COMPARED;
  const other = current && !set.moves.includes(current) ? current : undefined;
  const show = (uci: string, plies: number) => pin({ base: set.base, ucis: comparedLine(set, uci, results[uci]), at: set.prefix.length + plies });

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
          <button className="pv-act" onClick={() => showCompared(set)}>
            Add another move
          </button>
        )}
        {comparison && (
          <button className="pv-act" onClick={() => keepCompared(set, results)} title="Add every line to the analysis as a variation">
            Keep lines
          </button>
        )}
      </footer>
    </section>
  );
}
