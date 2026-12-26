import type { SupabaseClient } from '@supabase/supabase-js';

/** For tests: the cloud as the apps see it, with one row per id, and an older write never replaces a newer one. */
export function fakeCloud(): SupabaseClient {
  type Row = { id: string; client_updated_at: number; updated_at: string };
  const tables = new Map<string, Map<string, Row>>();
  let writes = 0;
  const from = (name: string) => {
    const rows = tables.get(name) ?? tables.set(name, new Map()).get(name)!;
    const q = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      range: async () => ({ data: [...rows.values()].sort((a, b) => a.updated_at.localeCompare(b.updated_at)), error: null }),
      upsert: async (up: Row[]) => {
        for (const r of structuredClone(up)) if ((rows.get(r.id)?.client_updated_at ?? -1) <= r.client_updated_at) rows.set(r.id, { ...r, updated_at: new Date(1e12 + ++writes).toISOString() });
        return { error: null };
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}
