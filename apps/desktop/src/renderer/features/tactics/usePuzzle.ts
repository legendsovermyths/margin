import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { isSound } from '@margin/core/trainer/ownPuzzles';
import { refute } from '@margin/core/trainer/refute';
import { fenOf, pvPositions } from '@margin/core/chess/position';
import { PuzzleSession, type Feedback, type SessionState } from '@margin/app/trainer/session';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import { play } from '../../lib/sound';
import { evaluate, loadRating, saveRating } from './store';

function sound(f: Feedback) {
  if (!(useApp.getState().settings?.sound ?? true)) return;
  if (f.kind !== 'move') return play(f.kind);
  const { san } = f;
  play(san.includes('#') ? 'end' : san.includes('+') ? 'check' : san.startsWith('O-O') ? 'castle' : san.includes('x') ? 'capture' : 'move');
}

/** The shared puzzle session, with this app's database, engine and sounds. */
export function usePuzzle(): { state: SessionState; session: PuzzleSession } {
  const [session] = useState(
    () =>
      new PuzzleSession({
        addAttempt: (a) => db.puzzleAttempts.add(a),
        getReview: (id) => db.puzzleReview.get(id),
        putReview: (r) => db.puzzleReview.put(r),
        deleteReview: (id) => db.puzzleReview.delete(id),
        saveRating,
        feedback: sound,
        refute: async (fen, uci) => {
          const after = pvPositions(fen, [uci])[1];
          const [ev] = after ? await evaluate([fenOf(after)], 1) : [];
          return ev && refute(fen, uci, ev);
        },
        sound: async (fen, uci) => {
          const after = pvPositions(fen, [uci])[1];
          if (!after) return false;
          const [b, a] = await evaluate([fen, fenOf(after)], 3);
          return isSound(fen, uci, b!, a!);
        },
      }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);
  useEffect(() => {
    const reload = () => void loadRating().then(session.setRating);
    reload();
    // Puzzles solved on another device change the rating.
    window.addEventListener('margin:synced', reload);
    return () => {
      window.removeEventListener('margin:synced', reload);
      session.dispose();
    };
  }, [session]);
  return useMemo(() => ({ state, session }), [state, session]);
}
