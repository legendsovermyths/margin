import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin, loadEnv } from 'electron-vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const alias = {
  '@core': resolve(__dirname, 'src/core'),
  '@shared': resolve(__dirname, 'src/shared'),
};

/**
 * The renderer may talk to one origin besides itself: the Supabase project that
 * syncs accounts (VITE_SUPABASE_URL). Without it, sync is off and nothing changes.
 */
function cspForSync(mode: string): Plugin {
  const url = loadEnv(mode, __dirname, 'VITE_').VITE_SUPABASE_URL;
  const origin = url ? new URL(url).origin : '';
  return {
    name: 'margin-csp-sync',
    transformIndexHtml: (html) => (origin ? html.replace("connect-src 'self'", `connect-src 'self' ${origin}`) : html),
  };
}

export default defineConfig(({ mode }) => ({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['chessops', '@badrap/result', 'zod'] })],
    resolve: { alias },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias: { ...alias, '@renderer': resolve(__dirname, 'src/renderer') } },
    plugins: [react(), cspForSync(mode)],
    build: { rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
  },
}));
