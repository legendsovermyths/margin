/** Build-time values shared by every process (electron-vite exposes VITE_* everywhere). */
interface ImportMetaEnv {
  /** Supabase project for cloud sync; public. Sync is off without it. */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase anon (public) key; row-level security protects the data. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
