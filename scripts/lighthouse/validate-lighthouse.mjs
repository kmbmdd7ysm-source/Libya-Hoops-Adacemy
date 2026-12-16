import { readFile, writeFile } from 'node:fs/promises';
import { assess, buildId, rounds } from './quality.mjs';

const revision = await buildId();
const rows = [];
const samplesByDevice = {};
for (const mode of ['mobile', 'desktop']) {
  const reports = [];
  for (let i = 1; i <= rounds; i++) {
    const base = 'reports/lighthouse-' + mode + '-' + i;
    const html = await readFile(base + '.html', 'utf8');
    if (!html.includes('<html') || !html.includes('Lighthouse'))
      throw new Error(base + ' invalid HTML');
    reports.push(JSON.parse(await readFile(base + '.json', 'utf8')));
  }
  const { scores, lcp, cls, tbt, samples, outliers } = assess(mode, reports, revision);
  samplesByDevice[mode] = samples;
  for (const s of outliers) {
    console.warn(
      `::warning title=Lighthouse variance::${mode} round ${s.round} performance ${s.performance}, TBT ${s.tbt} ms, LCP ${s.lcp} ms, CLS ${s.cls}, benchmark ${s.benchmark ?? 'unavailable'}`,
    );
  }
  const medianMs = (name) => {
    const values = reports.map((report) => report.audits?.[name]?.numericValue);
    return values.every(Number.isFinite) ? Math.round(values.sort((a, b) => a - b)[1]) : 'n/a';
  };
  rows.push(
    `| ${mode} | ${scores.performance} | ${scores.accessibility} | ${scores['best-practices']} | ${scores.seo} | ${medianMs('first-contentful-paint')} | ${Math.round(lcp)} | ${cls} | ${Math.round(tbt)} | ${medianMs('speed-index')} | ${medianMs('interactive')} |`,
  );
}
const summary = [
  '# Lighthouse Summary',
  '',
  'Build ' + revision,
  'Medians from ' + rounds + ' rounds per device.',
  '',
  '| Mode | Performance | Accessibility | Best practices | SEO | FCP (ms) | LCP (ms) | CLS | TBT (ms) | Speed Index (ms) | TTI (ms) |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...rows,
  '',
  'All rounds in execution order (including outliers)',
  '',
  '| Mode | Round | Performance | TBT (ms) | LCP (ms) | CLS | Benchmark |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...Object.entries(samplesByDevice).flatMap(([mode, samples]) =>
    samples.map(
      (s) =>
        `| ${mode} | ${s.round} | ${s.performance} | ${s.tbt} | ${s.lcp} | ${s.cls} | ${s.benchmark ?? 'n/a'} |`,
    ),
  ),
  '',
].join('\n');
await writeFile('reports/lighthouse-summary.md', summary);
console.log(summary);
