import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

// VM workers can reuse a module that captured a different suite's session
// or storefront mock. Re-evaluate dependencies once per file, before tests load.
vi.resetModules();

let warnSpy;
beforeAll(() => {
  const originalWarn = console.warn;
  warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
    if (String(args[0]).startsWith('Invalid USD_TO_LYD exchange rate;')) return;
    originalWarn(...args);
  });
});
afterEach(() => cleanup());
afterAll(() => warnSpy?.mockRestore());
