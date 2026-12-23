/** Undo and redo over immutable snapshots. */
export interface History<T> {
  past: T[];
  future: T[];
  /** The kind of edit recorded last, so a run of them (typing a note) is one step. */
  tag?: string;
}

export const HISTORY_LIMIT = 100;

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [] };
}

/** Remember `before`, the state an edit is about to replace. */
export function record<T>(h: History<T>, before: T, tag?: string): History<T> {
  if (tag && tag === h.tag && h.past.length) return { past: h.past, future: [], tag };
  return { past: [...h.past, before].slice(-HISTORY_LIMIT), future: [], tag };
}

export function undo<T>(h: History<T>, current: T): { state: T; history: History<T> } | undefined {
  const state = h.past.at(-1);
  if (state === undefined) return undefined;
  return { state, history: { past: h.past.slice(0, -1), future: [current, ...h.future] } };
}

export function redo<T>(h: History<T>, current: T): { state: T; history: History<T> } | undefined {
  const [state, ...future] = h.future;
  if (state === undefined) return undefined;
  return { state, history: { past: [...h.past, current], future } };
}
