import { useEffect, useState } from 'react';
import { whyFacts, whyItWorks } from '@margin/core/trainer/whyItWorks';
import { fenOf, pvPositions } from '@margin/core/chess/position';
import { quietNote } from '@margin/core/trainer/ownPuzzles';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import { evaluate } from './engine';

/**
 * "Why it works" for a finished puzzle. Board facts (motifs, mate) show at
 * once; the engine then checks the first position (MultiPV 2, for the
 * runner-up move) and the final one (for the defence that settles material).
 */
export function useWhy(puzzle: Puzzle | undefined, finished: boolean): { lines: string[]; checking: boolean } {
  const [state, setState] = useState<{ id?: string; lines: string[]; checking: boolean }>({ lines: [], checking: false });
  useEffect(() => {
    if (!puzzle || !finished) return;
    const id = puzzle.id;
    if (puzzle.quiet) return setState({ id, lines: quietNote(puzzle), checking: false });
    const base = whyFacts({ fen: puzzle.fen, moves: puzzle.moves });
    setState({ id, lines: base ? whyItWorks(base) : [], checking: true });
    const ctl = new AbortController();
    void (async () => {
      try {
        const line = pvPositions(puzzle.fen, puzzle.moves);
        const first = fenOf(line[1]!);
        const last = fenOf(line[line.length - 1]!);
        const ended = line[line.length - 1]!.isEnd();
        const [firstEv, finalEv] = await evaluate([first, ...(ended ? [] : [last])], 2, ctl.signal);
        const facts = whyFacts({ fen: puzzle.fen, moves: puzzle.moves, first: firstEv, final: finalEv });
        if (!ctl.signal.aborted) setState({ id, lines: facts ? whyItWorks(facts) : [], checking: false });
      } catch {
        if (!ctl.signal.aborted) setState((s) => ({ ...s, checking: false }));
      }
    })();
    return () => ctl.abort();
  }, [puzzle, finished]);
  return state.id === puzzle?.id && finished ? state : { lines: [], checking: false };
}
