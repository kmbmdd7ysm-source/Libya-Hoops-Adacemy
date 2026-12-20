import { assess, buildId, rounds } from './quality.mjs';
import { preview } from 'vite';
import { anonymousApi } from './anonymous-api.mjs';
import { mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';

const mode = process.argv[2] || 'mobile';
if (!['mobile', 'desktop'].includes(mode)) throw new Error(`Unsupported Lighthouse mode: ${mode}`);
const externalUrl = process.env.LIGHTHOUSE_URL?.trim();
let server;
let chrome;
let stopping = false;

const stop = async () => {
  if (stopping) return;
  stopping = true;
  if (chrome) {
    try {
      await chrome.kill();
    } catch {}
  }
  if (server) await server.close();
};
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => {
    await stop();
    process.exit(130);
  });

const waitReady = async (url) => {
  let lastError;
  for (let i = 0; i < 120; i += 1) {
    try {
      const response = await fetch(url, { redirect: 'manual' });
      const body = await response.text();
      if (response.ok && /<div id=["']root["']/.test(body)) return;
      lastError = new Error(`HTTP ${response.status}; expected application HTML`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Lighthouse server readiness failed for ${url}: ${lastError?.message || 'unknown error'}`,
  );
};

await mkdir('reports', { recursive: true });
await Promise.all([
  rm(`reports/lighthouse-${mode}.html`, { force: true }),
  rm(`reports/lighthouse-${mode}.json`, { force: true }),
]);

const revision = await buildId();
const reports = [];
let auditUrl = externalUrl;
try {
  if (!auditUrl) {
    server = await preview({
      configFile: false,
      envFile: false,
      preview: { host: '127.0.0.1', port: 0, cors: false },
      plugins: [
        {
          name: 'lighthouse-anonymous-home',
          configurePreviewServer({ middlewares }) {
            middlewares.use(anonymousApi);
          },
        },
      ],
    });
    auditUrl = 'http://127.0.0.1:' + server.httpServer.address().port;
    console.log('Local static build with synthetic guest session and commerce settings');
  }
  await waitReady(auditUrl);
  chrome = await chromeLauncher.launch({
    chromePath: process.env.CHROMIUM_PATH || process.env.CHROME_PATH || '/usr/bin/chromium',
    chromeFlags: [
      '--headless',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      // Isolate Chrome background traffic, not application requests. Keep
      // the original Lighthouse form factor, throttling and three cold loads.
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      ...(!externalUrl ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] : []),
    ],
  });
  for (let i = 1; i <= rounds; i++) {
    const result = await lighthouse(auditUrl, {
      port: chrome.port,
      output: ['html', 'json'],
      logLevel: process.env.LIGHTHOUSE_LOG_LEVEL || 'error',
      formFactor: mode,
      screenEmulation:
        mode === 'desktop'
          ? { mobile: false, width: 1440, height: 900, deviceScaleFactor: 1, disabled: false }
          : undefined,
    });
    const lhr = result?.lhr;
    if (!lhr) throw new Error('Lighthouse returned no result');
    if (lhr.runtimeError)
      throw new Error(
        lhr.runtimeError.message || lhr.runtimeError.code || 'Lighthouse runtime failure',
      );
    if (
      /chrome-error:\/\//i.test(lhr.finalDisplayedUrl || '') ||
      /NO_NAVSTART/i.test(JSON.stringify(lhr.runtimeError || ''))
    ) {
      throw new Error(
        `Invalid Lighthouse navigation result: ${lhr.finalDisplayedUrl || 'unknown URL'}`,
      );
    }
    for (const category of ['performance', 'accessibility', 'best-practices', 'seo']) {
      if (!Number.isFinite(lhr.categories?.[category]?.score))
        throw new Error(`Missing or null Lighthouse category: ${category}`);
    }
    if (
      !externalUrl &&
      (lhr.finalDisplayedUrl !== new URL(auditUrl).href ||
        lhr.audits['network-requests'].details.items.some(
          ({ url }) => /^https?:/.test(url) && new URL(url).origin !== new URL(auditUrl).origin,
        ))
    )
      throw new Error('Unexpected external navigation or resource in local Lighthouse audit');
    const [html, json] = result.report;
    if (!html || !json) throw new Error('Lighthouse did not generate both HTML and JSON reports');
    const tagged = {
      ...JSON.parse(json),
      academyBuild: revision,
      academyApi: externalUrl ? 'external' : 'synthetic-guest',
    };
    reports.push(tagged);
    await writeFile(`reports/lighthouse-${mode}-${i}.html`, html);
    await writeFile(`reports/lighthouse-${mode}-${i}.json`, JSON.stringify(tagged));
  }
  const median = [...reports].sort(
    (a, b) => a.categories.performance.score - b.categories.performance.score,
  )[1];
  const sample = reports.indexOf(median) + 1;
  await writeFile(
    `reports/lighthouse-${mode}.html`,
    await readFile(`reports/lighthouse-${mode}-${sample}.html`),
  );
  await writeFile(`reports/lighthouse-${mode}.json`, JSON.stringify(median));
  console.log(mode, revision, assess(mode, reports, revision));
} finally {
  await stop();
}
