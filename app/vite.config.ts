import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: true },
  build: { target: 'es2022', sourcemap: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    // Server-backed suites boot a real API + embedded PostgreSQL per file.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
} as never);
