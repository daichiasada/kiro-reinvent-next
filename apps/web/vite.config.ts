import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Static web app shell. No backend, AWS SDK, storage, or device API is wired in T-011.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
