import { expect, it } from 'vitest';
import { HISTORY_LIMIT, emptyHistory, record, redo, undo } from './history';

it('undoes and redoes, and a new edit drops what was undone', () => {
  let h = record(record(emptyHistory<number>(), 0), 1); // now at 2
  const back = undo(h, 2)!;
  expect(back.state).toBe(1);
  expect(redo(back.history, back.state)!.state).toBe(2);
  h = record(back.history, 1);
  expect(redo(h, 5)).toBeUndefined();
  expect(undo(emptyHistory<number>(), 0)).toBeUndefined();
});

it('merges a run of edits with one tag, but not across an undo', () => {
  let h = record(record(emptyHistory<string>(), '', 'note'), 'a', 'note');
  expect(h.past).toEqual(['']);
  h = record(h, 'ab');
  expect(h.past).toEqual(['', 'ab']);
  const back = undo(record(emptyHistory<string>(), 'x', 'note'), 'y')!;
  expect(record(back.history, 'x', 'note').past).toEqual(['x']);
});

it('forgets the oldest steps', () => {
  let h = emptyHistory<number>();
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = record(h, i);
  expect(h.past).toHaveLength(HISTORY_LIMIT);
  expect(h.past[0]).toBe(5);
});
