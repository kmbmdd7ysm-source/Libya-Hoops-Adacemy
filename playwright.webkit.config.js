// Run against a local production build with PLAYWRIGHT_BASE_URL set.
import { defineConfig } from '@playwright/test';
import suite from './playwright.config.js';
const launchOptions = process.env.WEBKIT_PATH ? { executablePath: process.env.WEBKIT_PATH } : {};
export default defineConfig({
  ...suite,
  use: { ...suite.use, browserName: 'webkit', launchOptions },
  outputDir: 'reports/webkit-artifacts',
  reporter: [['list'], ['html', { outputFolder: 'reports/webkit', open: 'never' }]],
  projects: [
    {
      name: 'webkit-phone',
      use: { isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } },
    },
    { name: 'webkit-desktop', use: { viewport: { width: 1366, height: 900 } } },
  ],
});
