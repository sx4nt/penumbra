import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'chrome140', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.{ts,mjs}'], testTimeout: 60000, retry: process.env.CI ? 2 : 0 },
});
