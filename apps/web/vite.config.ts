import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api/v1/realtime': { target: (process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8787').replace(/^http/, 'ws'), ws: true },
      '/api': process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8787',
    },
  },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
});
