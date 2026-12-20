import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite 루트는 client/, 빌드 결과는 client/dist 로 나온다.
// server/index.js 가 client/dist 정적 파일을 서빙한다.
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/healthz': 'http://localhost:3000',
    },
  },
});
