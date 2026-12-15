import { describe, expect, it, vi } from 'vitest';
import { safeInternalReturnPath } from '../src/utils/safeReturnPath';
describe('safeInternalReturnPath', () => {
  it.each(['/checkout', '/shop', '/products/core-logo-tee', '/order-tracking?x=1'])(
    `accepts %s`,
    (p) => expect(safeInternalReturnPath(p, '/')).toBe(p),
  );
  it.each([
    '//evil.example',
    'https://evil.example',
    '%2F%2Fevil.example',
    '/%5Cevil',
    ' /checkout ',
    '%E0%A4%A',
    '/admin-secret',
  ])(`rejects %s`, (p) => expect(safeInternalReturnPath(p, '/')).toBe('/'));

  it.each([
    { origin: 'https://outside.example' },
    { username: 'unexpected' },
    { password: 'unexpected' },
  ])('requires the browser parser to return a same-origin, credential-free URL %j', (fields) => {
    // Simulate a divergent parser result without relaxing the independent
    // checks on the original input or on the normalized route.
    const parsed = new URL('/shop', 'https://lha.internal');
    Object.defineProperties(
      parsed,
      Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { value }])),
    );
    vi.stubGlobal(
      'URL',
      class {
        constructor() {
          return parsed;
        }
      },
    );
    try {
      expect(safeInternalReturnPath('/shop', '/cart')).toBe('/cart');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
