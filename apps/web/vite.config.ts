import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { localShareRelay } from './scripts/local-share-relay.ts';

// Static web app shell plus the separate read-only share bundle (T-021).
// `share/index.html` builds to `dist/share/index.html`, so the old URL shape
// `/share/#<uuid>` works on any static host without a server route.
// T-056 adds a dev/preview-only relay so locally published reference links
// (`/share/<uuid>` plus Markdown/llms.txt) work across browser contexts.
export default defineConfig({
  plugins: [react(), localShareRelay()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        share: fileURLToPath(new URL('./share/index.html', import.meta.url)),
      },
    },
  },
});
