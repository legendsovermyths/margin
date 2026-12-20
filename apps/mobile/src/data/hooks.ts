import { useEffect, useRef, useState, type DependencyList } from 'react';
import type { SqlStore } from '@margin/app/db/sqlStore';
import { getStore } from './store';

/**
 * Run `query` against the store, and again whenever a committed change writes
 * one of `tables`. Returns undefined until the first result.
 */
export function useStoreQuery<T>(query: (store: SqlStore) => Promise<T>, deps: DependencyList, tables: readonly string[]): T | undefined {
  const [value, setValue] = useState<T>();
  const run = useRef(query);
  run.current = query;
  useEffect(() => {
    let alive = true;
    let seq = 0;
    let off = () => {};
    const load = (store: SqlStore) => {
      const n = ++seq;
      void run.current(store).then((v) => {
        if (alive && n === seq) setValue(v);
      });
    };
    void getStore().then((store) => {
      if (!alive) return;
      load(store);
      off = store.subscribe((written) => {
        if (tables.some((t) => written.has(t))) load(store);
      });
    });
    return () => {
      alive = false;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}
