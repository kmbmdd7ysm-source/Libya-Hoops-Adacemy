import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.{js,jsx,mjs}'],
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'json-summary', 'html'],
      include: [
        'src/{services,hooks,context,utils}/**/*.{js,jsx}',
        'src/config/{commerce,shipping}.js',
        'api/**/*.js',
        'server/**/*.{js,mjs}',
      ],
      thresholds: { lines: 100, functions: 100, branches: 92, statements: 97 },
    },
  },
});
