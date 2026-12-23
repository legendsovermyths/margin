import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import type { Threat } from '@margin/core/explain/threat';
import type { Balance, BalanceLine } from '@margin/core/positional/balance';
import { Kbd } from '../../design/components';
import { moveArrow } from '../../lib/arrows';

/** What a line of the answer points at. Things that help the other side are drawn as threats. */
export function whyShapes(l: BalanceLine | undefined, orientation: 'white' | 'black', me?: 'white' | 'black'): DrawShape[] {
  if (!l) return [];
  const brush = me && l.side !== me ? 'threat' : 'best';
  return [...l.rings.map((sq): DrawShape => ({ orig: sq as Key, brush })), ...l.arrows.map((a) => moveArrow(`${a.from}${a.to}`, orientation, brush))];
}

export const whyLines = (b: Balance): BalanceLine[] => (b.but ? [...b.lines, b.but] : b.lines);

/**
 * "Why is White better?" and its answer: a few plain points about the position
 * on the board. The one under the pointer or the keyboard is drawn on it.
 */
export interface ThreatState {
  open: boolean;
  value?: Threat | 'checking' | 'failed';
  onToggle(): void;
}

export function WhyBetter({ balance, open, at, threat, onToggle, onPoint }: { balance: Balance; open: boolean; at: number; /** Missing when there's no engine to ask. */ threat?: ThreatState; onToggle(): void; onPoint(i: number): void }) {
  return (
    <div className="why">
      <div className="why-asks">
        <button className="why-ask" aria-expanded={open} onClick={onToggle}>
          {balance.question} <Kbd>w</Kbd>
        </button>
        {threat && (
          <button className="why-ask" aria-expanded={threat.open} onClick={threat.onToggle}>
            What’s the threat? <Kbd>x</Kbd>
          </button>
        )}
      </div>
      {threat?.open && (
        <p className="why-point is-on" role="status">
          {!threat.value || threat.value === 'checking' ? 'Looking for it' : threat.value === 'failed' ? 'Stockfish couldn’t check this position.' : threat.value.text}
        </p>
      )}
      {open && (
        <ul className="why-points">
          {whyLines(balance).map((l, i) => {
            const drawn = l.rings.length + l.arrows.length > 0;
            const text = l === balance.but ? `But ${lowerFirst(l.text)}` : l.text;
            return (
              <li key={i}>
                {drawn ? (
                  <button className={`why-point ${i === at ? 'is-on' : ''}`} aria-pressed={i === at} onMouseEnter={() => onPoint(i)} onFocus={() => onPoint(i)} onClick={() => onPoint(i)}>
                    {text}
                  </button>
                ) : (
                  <p className="why-point">{text}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** "White's king…" keeps its capital; "Your king…" doesn't. */
export const lowerFirst = (s: string) => (/^(White|Black)\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
