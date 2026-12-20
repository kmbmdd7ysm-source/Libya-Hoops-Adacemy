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
      reportsDirectory: './coverage-critical',
      reporter: ['text', 'text-summary', 'json', 'json-summary', 'html', 'lcov'],
      include: [
        'src/services/sync/**',
        'src/services/account/**',
        'src/services/{cashJournal,cashRecovery,checkoutCart,checkoutSession,hostedCheckout,hostedJournal}.js',
        'src/utils/{publicInventory,recoverableLazy,checkoutTerms}.js',
        'src/services/money.js',
        'src/services/commercePreferences.js',
        'src/config/commerce.js',
        'src/utils/payments.js',
        'src/utils/analytics.js',
        'src/utils/errors.js',
        'src/utils/registerPwa.js',
      ],
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
