import { afterEach, expect, it, vi } from 'vitest';
import { centerVisionBase } from '../server/center-vision.js';
import customer from '../api/customer.js';
import lookup from '../api/center-vision-order-lookup.js';
import health from '../api/order-sync-health.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('only routes anonymous catalog reads from previews to the live fallback', async () => {
  vi.stubEnv('CENTER_VISION_API_BASE_URL', undefined);
  vi.stubEnv('CENTER_VISION_PREVIEW_API_BASE_URL', undefined);
  vi.stubEnv('VERCEL_ENV', 'production');
  const live = centerVisionBase();
  expect(live).toMatch(/^https:\/\/.+\.neon\.tech\/api$/);
  vi.stubEnv('VERCEL_ENV', 'preview');
  expect(centerVisionBase(true)).toBe(live);
  expect(() => centerVisionBase()).toThrow('missing_preview_api');
  vi.stubGlobal('fetch', vi.fn());
  for (const [handler, request] of [
    [customer, { method: 'GET', query: { action: 'status' } }],
    [
      lookup,
      {
        method: 'POST',
        body: { email: 'synthetic@example.invalid', orderNumber: 'LH-ORD-0000001' },
      },
    ],
    [health, { method: 'GET' }],
  ]) {
    const response = { setHeader: vi.fn(), json: vi.fn(), status: vi.fn().mockReturnThis() };
    await handler({ headers: {}, ...request }, response);
    expect(response.status).toHaveBeenCalledWith(503);
  }
  expect(fetch).not.toHaveBeenCalled();
  vi.stubEnv('CENTER_VISION_PREVIEW_API_BASE_URL', live.replace('/api', '/preview'));
  expect(() => centerVisionBase()).toThrow('preview_requires_isolated_api');
});
it('scopes writes to a separate explicit origin, including after a config change', () => {
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('CENTER_VISION_API_BASE_URL', 'https://api.example.invalid/api');
  vi.stubEnv('CENTER_VISION_PREVIEW_API_BASE_URL', 'https://API.example.invalid:443/sandbox');
  expect(() => centerVisionBase()).toThrow('preview_requires_isolated_api');
  vi.stubEnv('CENTER_VISION_PREVIEW_API_BASE_URL', 'https://testing.example.invalid/api///');
  expect(centerVisionBase()).toBe('https://testing.example.invalid/api');
  expect(centerVisionBase(true)).toBe(centerVisionBase());
  vi.stubEnv('VERCEL_ENV', 'production');
  expect(centerVisionBase()).toBe('https://api.example.invalid/api');
});
it.each([
  'http://local.invalid',
  'https://u@a.invalid',
  'https://:x@a.invalid',
  'https://a.invalid/?foo',
  'https://a.invalid/#fragment',
  'https://a.invalid.',
  ' ',
  '/api',
])('rejects ambiguous endpoint %s', (address) => {
  vi.stubEnv('CENTER_VISION_API_BASE_URL', address);
  expect(() => centerVisionBase()).toThrow();
});
