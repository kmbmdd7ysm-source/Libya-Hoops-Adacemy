import { anonymousApi } from '../scripts/lighthouse/anonymous-api.mjs';
// @vitest-environment node
import { expect, it } from 'vitest';
import { assess } from '../scripts/lighthouse/quality.mjs';

const runs = () =>
  [0.89, 0.94, 1].map((performance, index) => ({
    fetchTime: new Date(Date.now() - 1000 * (index + 1)).toISOString(),
    finalDisplayedUrl: 'http://localhost:4173/',
    lighthouseVersion: '13',
    academyBuild: 'fixture',
    configSettings: { formFactor: 'mobile', throttling: { rttMs: 150 } },
    categories: {
      performance: { score: performance },
      accessibility: { score: 1 },
      seo: { score: 1 },
      'best-practices': { score: 1 },
    },
    audits: {
      'largest-contentful-paint': { numericValue: 1400 + (2 - index) * 100 },
      'cumulative-layout-shift': { numericValue: 0 },
      'total-blocking-time': { numericValue: 19 },
    },
  }));

it('uses independent medians from three identical profiles', () => {
  expect(assess('mobile', runs(), 'fixture')).toMatchObject({
    scores: { performance: 94 },
    lcp: 1500,
  });
});

it.each([
  ['missing', (r) => r.pop()],
  [
    'duplicated',
    (r) => {
      r[2] = r[1];
    },
  ],
  [
    'different build',
    (r) => {
      r[1].academyBuild = 'old';
    },
  ],
  [
    'stale',
    (r) => {
      r[0].fetchTime = '2020-01-01';
    },
  ],
  [
    'different throttle',
    (r) => {
      r[0].configSettings.throttling.rttMs = 0;
    },
  ],
  [
    'wrong device',
    (r) => {
      r[0].configSettings.formFactor = 'desktop';
    },
  ],
  [
    'zero',
    (r) => {
      r[0].categories.performance.score = 0;
    },
  ],
  [
    'slow median',
    (r) => {
      r[1].categories.performance.score = 0.89;
    },
  ],
  [
    'missing measurement',
    (r) => {
      delete r[1].audits['largest-contentful-paint'];
    },
  ],
  [
    'blocking time',
    (r) =>
      r.forEach((row) => {
        row.audits['total-blocking-time'].numericValue = 201;
      }),
  ],
])('rejects Lighthouse evidence with %s', (_, modify) => {
  const reports = runs();
  modify(reports);
  expect(() => assess('mobile', reports, 'fixture')).toThrow();
});

it('provides only the two anonymous home reads for local Lighthouse runs', () => {
  const read = (url, method = 'GET') => {
    const headers = {};
    return anonymousApi(
      { url, method },
      {
        setHeader: (key, value) => {
          headers[key] = value;
        },
        end: (body) => {
          expect(headers['Cache-Control']).toBe('private, no-store');
          expect(headers['Content-Type']).toBe('application/json');
          return JSON.parse(body);
        },
      },
      () => 'unhandled',
    );
  };
  expect(read('/api/customer?action=session')).toEqual({ user: null, requiresPassword: false });
  expect(read('/api/commerce-settings')).toEqual({ ok: true, usdToLydRate: 9 });
  expect(read('/api/customer?action=orders')).toBe('unhandled');
  expect(read('/api/commerce-settings?view=payment-methods')).toBe('unhandled');
  expect(read('/api/customer?action=session', 'POST')).toBe('unhandled');
  expect(read('/')).toBe('unhandled');
});

it('keeps the first-load stall and machine speed in the record despite a healthy median', () => {
  const a = runs();
  for (const report of a) report.categories.performance.score = 1;
  a[0].environment = { benchmarkIndex: 1812.5 };
  a[0].categories.performance.score = 0.74;
  a[0].audits['total-blocking-time'].numericValue = 1438.5;
  const result = assess('mobile', a, 'fixture');
  expect(result.scores.performance).toBe(100);
  expect(result.samples.map((s) => s.performance)).toEqual([74, 100, 100]);
  expect(result.outliers).toEqual([
    expect.objectContaining({ round: 1, tbt: 1438.5, benchmark: 1812.5 }),
  ]);
  expect(result.samples[1].benchmark).toBeNull();
});
