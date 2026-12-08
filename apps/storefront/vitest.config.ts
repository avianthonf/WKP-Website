import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  // Match Next.js: components use the automatic JSX runtime without importing React.
  esbuild: { jsx: 'automatic' },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: [path.resolve(__dirname, './test/setup.ts')],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
    },
  },
});
