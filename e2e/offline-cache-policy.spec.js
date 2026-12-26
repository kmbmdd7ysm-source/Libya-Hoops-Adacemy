import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

test.use({ serviceWorkers: 'allow' });

async function openStore() {
  const root = path.resolve('dist');
  const session = {
    id: 'local-test-account',
    email: 'pwa@example.invalid',
    emailVerifiedAt: '2026-01-01',
    profile: {},
  };
  let faqReads = 0,
    reads = 0,
    disconnected = false;
  const mime = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
  };
  const server = createServer(async (req, res) => {
    if (disconnected) return req.socket.destroy();
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && req.url === '/faq?offline-check=1') faqReads++;
      if (url.pathname === '/offline-fallback.html') {
        res.writeHead(308, { Location: '/offline-fallback' });
        return res.end();
      }
      if (url.pathname === '/offline-fallback') url.pathname += '.html';
      if (url.pathname.startsWith('/api/')) {
        const act = url.searchParams.get('action');
        const customer = url.pathname === '/api/customer';
        if (customer && act === 'session') reads++;
        const data =
          customer && act === 'session'
            ? { user: session }
            : customer && ['addresses', 'orders'].includes(act)
              ? []
              : {};
        res.writeHead(200, {
          'Cache-Control': 'private, no-store',
          'Content-Type': 'application/json',
        });
        return res.end(JSON.stringify(data));
      }
      let file = path.resolve(root, '.' + url.pathname);
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(404);
        return res.end();
      }
      if (!(await stat(file).catch(() => null))?.isFile()) {
        const index = path.join(file, 'index.html');
        file = (await stat(index).catch(() => null))?.isFile()
          ? index
          : path.join(root, 'index.html');
      }
      const body = await readFile(file);
      // Intentionally cacheable HTML. The worker must still protect private navigations.
      res.writeHead(200, {
        'Cache-Control': 'public, max-age=60',
        'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      });
      res.end(body);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const stop = () =>
    new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    });
  return {
    origin,
    reads: () => reads,
    faqReads: () => faqReads,
    disconnect: (value) => {
      disconnected = value;
    },
    stop: async () => {
      if (server.listening) await stop();
    },
  };
}

test('offline navigation can retry the original public URL after reconnecting', async ({
  page,
  context,
  browserName,
}) => {
  const { origin, disconnect, stop, faqReads } = await openStore();
  try {
    await page.goto(origin + '/help');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const active = navigator.serviceWorker.controller;
          return active?.state === 'activated' && !!(await caches.match('/offline-fallback'));
        }),
      )
      .toBe(true);
    // Exercise a controlled navigation before taking the origin offline.
    // WebKit can attach the controller before its new navigation client is ready.
    await page.reload();
    await expect(page.locator('.site-header')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state))
      .toBe('activated');
    // WebKit's emulated offline mode interrupts navigation before the
    // service worker runs. Drop the connection at the server in every engine.
    disconnect(true);
    if (browserName !== 'webkit') await context.setOffline(true);
    const offline = await page.goto(origin + '/faq?offline-check=1');
    expect(offline.status()).toBe(200);
    expect(offline.headers()['cache-control']).toBe('no-store');
    await expect(page.locator('h1')).toHaveText('الاتصال مقطوع');
    await expect
      .poll(() => page.locator('main img').evaluate((img) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(page).toHaveURL(/faq\?offline-check=1/);
    expect(faqReads()).toBe(0);
    disconnect(false);
    if (browserName !== 'webkit') await context.setOffline(false);
    // A second WebKit navigation can fail before it ever reaches the worker.
    // Prove retry mounts the current release in this document with its CSS.
    await page.evaluate(() => {
      window.offlineRecoveryDocument = document;
    });
    await page.locator('nav a').first().click();
    await expect(page.locator('.faq-jump-nav')).toBeVisible();
    await expect(page).toHaveURL(origin + '/faq?offline-check=1');
    expect(faqReads()).toBeGreaterThan(0);
    expect(faqReads()).toBe(1);
    expect(
      await page.evaluate(
        () =>
          window.offlineRecoveryDocument === document &&
          !!document.querySelector('link[rel=stylesheet][media=all]')?.sheet,
      ),
    ).toBe(true);
    await expect(page.locator('nav a[href=""]')).toHaveCount(0);
    expect(await page.evaluate(async () => !!(await caches.match(location.href)))).toBe(false);
  } finally {
    await stop();
  }
});

test('an installed worker reads the current account over HTTP and serves only public content after disconnection', async ({
  page,
}) => {
  const { origin, reads, stop } = await openStore();
  try {
    await page.goto(origin);
    await page.locator('.site-header').waitFor();
    await page.keyboard.press('Tab');
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30000 })
      .toBe(true);
    await page.goto(origin + '/help');
    const before = reads();
    await page.goto(origin + '/account');
    await expect(page.locator('.account-section-picker select')).toBeAttached();
    expect(reads()).toBeGreaterThan(before);
    await page.goto(origin + '/favorites');
    await page.goto(origin + '/help?lang=en');
    const saved = await page.evaluate(async () => {
      const keys = [];
      for (const name of await caches.keys())
        for (const r of await (await caches.open(name)).keys()) {
          const u = new URL(r.url);
          keys.push(u.pathname + u.search);
        }
      return keys;
    });
    expect(saved).toContain('/help');
    expect(saved).toContain('/offline-fallback');
    expect(
      saved.filter(
        (p) =>
          p.startsWith('/api/') ||
          p.startsWith('/account') ||
          p.startsWith('/favorites') ||
          p.includes('?'),
      ),
    ).toEqual([]);
    const approved = await page.evaluate(async () => await (await caches.match('/help')).text());
    await stop();
    const offline = await page.goto(origin + '/help', { waitUntil: 'commit' });
    expect(await offline.text()).toBe(approved);
    const privatePage = await page
      .goto(origin + '/account', { waitUntil: 'commit' })
      .catch(() => null);
    expect(privatePage?.ok() || false).toBe(false);
  } finally {
    await stop();
  }
});
