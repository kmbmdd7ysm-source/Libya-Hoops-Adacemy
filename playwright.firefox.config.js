import { defineConfig } from '@playwright/test';
import suite from './playwright.config.js';

export default defineConfig({
  ...suite,
  use: { ...suite.use, browserName: 'firefox', launchOptions: {} },
  outputDir: 'reports/firefox-artifacts',
  reporter: [['list'], ['html', { outputFolder: 'reports/firefox', open: 'never' }]],
  projects: [{ name: 'firefox-desktop', use: { viewport: { width: 1366, height: 900 } } }],
});
