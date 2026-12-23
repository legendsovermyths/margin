import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as Haptics from 'expo-haptics';
import { isSound } from '@margin/core/trainer/ownPuzzles';
import { refute } from '@margin/core/trainer/refute';
import { fenOf, pvPositions } from '@margin/core/chess/position';
import { PuzzleSession, type Feedback, type SessionState } from '@margin/app/trainer/session';
import { getStore } from '../../data/store';
import { useStoreQuery } from '../../data/hooks';
import { loadRating, saveRating } from './data';
import { evaluate } from './engine';

/** Your own moves tick; right and wrong each feel different. */
function haptic(f: Feedback) {
  const done =
    f.kind === 'move'
      ? f.by === 'solver'
        ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        : undefined
      : Haptics.notificationAsync(f.kind === 'wrong' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
  void done?.catch(() => {});
}

/** The shared puzzle session, with this app's store, engine and haptics. */
export function usePuzzle(): { state: SessionState; session: PuzzleSession } {
  const [session] = useState(
    () =>
      new PuzzleSession({
        addAttempt: async (a) => (await getStore()).addAttempt(a),
        getReview: async (id) => (await getStore()).getPuzzleReview(id),
        putReview: async (r) => (await getStore()).putPuzzleReview(r),
        deleteReview: async (id) => (await getStore()).deletePuzzleReview(id),
        saveRating,
        feedback: haptic,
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
  // The stored rating, again whenever it changes (puzzles solved on another device change it).
  const stored = useStoreQuery((store) => loadRating(store), [], ['meta']);
  useEffect(() => {
    if (stored) session.setRating(stored);
  }, [stored, session]);
  useEffect(() => session.dispose, [session]);
  return useMemo(() => ({ state, session }), [state, session]);
}
