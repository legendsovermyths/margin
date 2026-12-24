import { isError } from '@margin/core/classify/classify';
import { formatEval } from '@margin/core/maths/winprob';
import type { Path } from '@margin/core/analysis/tree';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { CLASS_LABEL } from '../../design/glyphs/glyphs';
import { LineMoves } from './LineMoves';
import type { Explanation } from '@margin/app/analysis/explain';

const TERMINAL = { checkmate: 'Checkmate', stalemate: 'Stalemate', insufficient: 'Draw by insufficient material', repetition: 'Draw by repetition', 'fifty-moves': 'Draw by the 50-move rule' };

/** What the move on the board does, what was better, and how play goes on. */
export function UnderstandPanel({
  title,
  fen,
  explanation,
  base,
  prefix,
  before,
  onCompare,
}: {
  /** The move with its number, or undefined where no move has been played. */
  title?: string;
  /** The position on the board. */
  fen: string;
  explanation: Explanation;
  /** Where lines from this position start: a move of the tree, then previewed moves. */
  base: Path;
  prefix: readonly string[];
  /** The same for lines that replace the move. */
  before?: { base: Path; prefix: readonly string[] };
  onCompare(): void;
}) {
  const ready = explanation.status === 'ready' ? explanation : undefined;
  const move = ready?.move;
  const better = move && !move.classification.isTopMove && move.classification.cls !== 'forced' ? move.before.lines[0] : undefined;
  return (
    <>
      <section className="ap-section un" aria-live="polite">
        {title && (
          <header className="un-head">
            <h3 className="serif un-move">{title}</h3>
            {move && (
              <span className="un-grade t-2">
                <ClassGlyph cls={move.classification.cls} size={14} />
                {CLASS_LABEL[move.classification.cls]}
              </span>
            )}
            {move && move.classification.cls !== 'forced' && (
              <button className="pv-act un-compare" onClick={onCompare} title={better ? "Put this move next to the engine's choice" : 'Put this move next to the next best'}>
                Compare
              </button>
            )}
            {ready && !ready.position.terminal && <span className="un-eval mono">{formatEval(ready.position.lines[0])}</span>}
          </header>
        )}
        {explanation.status === 'off' ? (
          <p className="t-3 un-text">Stockfish is not ready</p>
        ) : explanation.status === 'failed' ? (
          <p className="t-3 un-text">This move could not be analysed</p>
        ) : !title ? (
          <p className="t-2 un-text">Play a move on the board to see what it does, or pick one below.</p>
        ) : move ? (
          <p className="un-text selectable">{move.text}</p>
        ) : (
          <p className="t-3 un-text">Working it out</p>
        )}
      </section>
      {better && before && (
        <section className="ap-section">
          <header className="ap-head">
            <h3 className="ap-title">{isError(move!.classification.cls) ? 'The better line' : "The engine's choice"}</h3>
          </header>
          <div className="ap-line">
            <span className="ap-line-eval mono">{formatEval(better)}</span>
            <LineMoves fen={move!.fen} pv={better.pvUci} {...before} />
          </div>
        </section>
      )}
      {ready && (
        <section className="ap-section">
          <header className="ap-head">
            <h3 className="ap-title">{ready.position.terminal ? 'Game over' : 'What comes next'}</h3>
          </header>
          {ready.position.terminal ? (
            <p className="t-2 ap-empty">{TERMINAL[ready.position.terminal]}</p>
          ) : (
            <div className="ap-lines">
              {ready.position.lines.map((l) => (
                <div key={l.rank} className="ap-line">
                  <span className="ap-line-eval mono">{formatEval(l)}</span>
                  <LineMoves fen={fen} pv={l.pvUci} base={base} prefix={prefix} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
