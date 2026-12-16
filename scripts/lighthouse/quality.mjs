import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const rounds = 3;
const thresholds = { performance: 0.9, accessibility: 0.95, 'best-practices': 0.95, seo: 0.95 };
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Tie local measurements to the same generated entry, including its hashed
// script and style links. CI additionally binds the reports to the revision.
export async function buildId() {
  const html = await readFile('dist/index.html');
  return (
    (process.env.GITHUB_SHA || 'local') + ':' + createHash('sha256').update(html).digest('hex')
  );
}

export function assess(mode, reports, expectedBuild, now = Date.now()) {
  if (reports.length !== rounds) throw new Error('Missing Lighthouse rounds');
  const metric = (report, name) => report.audits?.[name]?.numericValue;
  const seen = new Set();
  let settings;
  for (const report of reports) {
    const timestamp = Date.parse(report.fetchTime);
    if (
      !Number.isFinite(timestamp) ||
      timestamp > now ||
      now - timestamp > 3600_000 ||
      seen.has(timestamp) ||
      report.academyBuild !== expectedBuild
    )
      throw new Error(mode + ' Lighthouse evidence is stale, duplicated or for another build');
    seen.add(timestamp);
    const config = report.configSettings;
    const run = JSON.stringify([
      config?.screenEmulation,
      config?.throttling,
      config?.throttlingMethod,
      report.lighthouseVersion,
      report.finalDisplayedUrl,
    ]);
    if (
      report.runtimeError ||
      !report.lighthouseVersion ||
      !report.finalDisplayedUrl ||
      config?.formFactor !== mode ||
      (settings && run !== settings)
    )
      throw new Error(mode + ' Lighthouse rounds have incompatible evidence');
    settings = run;
    for (const name of Object.keys(thresholds)) {
      const score = report.categories?.[name]?.score;
      if (!Number.isFinite(score) || score <= 0 || score > 1)
        throw new Error(mode + ' invalid Lighthouse score: ' + name);
    }
    for (const name of [
      'largest-contentful-paint',
      'cumulative-layout-shift',
      'total-blocking-time',
    ]) {
      const value = metric(report, name);
      if (!Number.isFinite(value) || value < 0 || (name === 'largest-contentful-paint' && !value))
        throw new Error(mode + ' missing or invalid metric: ' + name);
    }
  }
  const scores = {};
  for (const [name, minimum] of Object.entries(thresholds)) {
    const value = median(reports.map((report) => report.categories[name].score));
    if (value < minimum)
      throw new Error(mode + ' median ' + name + ' ' + value + ' below ' + minimum);
    scores[name] = Math.round(value * 100);
  }
  const measured = (name) => median(reports.map((report) => metric(report, name)));
  const lcp = measured('largest-contentful-paint');
  const cls = measured('cumulative-layout-shift');
  const tbt = measured('total-blocking-time');
  if (lcp > 2500 || cls > 0.1 || tbt > 200)
    throw new Error(mode + ' exceeded Lighthouse budgets: ' + JSON.stringify({ lcp, cls, tbt }));
  // Keep a slow first load visible even if the median passes the release gate.
  const samples = reports.map((report, index) => ({
    round: index + 1,
    performance: Math.round(report.categories.performance.score * 100),
    tbt: metric(report, 'total-blocking-time'),
    cls: metric(report, 'cumulative-layout-shift'),
    lcp: metric(report, 'largest-contentful-paint'),
    benchmark: Number.isFinite(report.environment?.benchmarkIndex)
      ? report.environment.benchmarkIndex
      : null,
  }));
  const outliers = samples.filter(
    ({ performance, tbt, lcp, cls }) => performance < 95 || tbt > 200 || lcp > 2500 || cls > 0.1,
  );
  return { scores, lcp, cls, tbt, samples, outliers };
}
