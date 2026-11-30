import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The website lives in ./web and is built into ./dist, which the Cloudflare server serves.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
});
