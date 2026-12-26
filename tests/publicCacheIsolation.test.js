// @vitest-environment node
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync('public/sw.js', 'utf8');
const origin = 'https://academy.example';
const key = (request) => new URL(request.url ?? request, origin).href;
const offline = () => Promise.reject(new TypeError('offline'));

function worker() {
  const handlers = {};
  const fetch = vi.fn(offline);
  const buckets = new Map();
  const open = vi.fn(async (name) => {
    if (!buckets.has(name)) buckets.set(name, new Map());
    const records = buckets.get(name);
    return {
      put: async (request, response) => records.set(key(request), response),
      match: async (request) => records.get(key(request))?.clone(),
      delete: async (request) => records.delete(key(request)),
      keys: async () => [...records.keys()],
    };
  });
  const names = vm.runInNewContext(source + '\n;({ STATIC, MEDIA, PAGES })', {
    self: { addEventListener: (type, handler) => (handlers[type] = handler) },
    location: { origin },
    caches: { open, delete: async (name) => buckets.delete(name) },
    fetch,
    URL,
    Response,
    Headers,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  async function seed(bucket, path, response) {
    const cache = await open(names[bucket]);
    await cache.put(path, response);
  }
  async function request(path, { headers, mode = 'navigate', method = 'GET' } = {}) {
    let reply;
    const waits = [];
    handlers.fetch({
      request: { url: key(path), headers: new Headers(headers), mode, method, cache: 'default' },
      respondWith: (response) => {
        reply = response;
      },
      waitUntil: (task) => waits.push(task),
    });
    const response = await reply;
    await Promise.all(waits);
    return response;
  }
  const clear = () =>
    handlers.message({ data: { type: 'CLEAR_SAFE_CACHES' }, waitUntil: (task) => task });
  const install = () => handlers.install({ waitUntil: (task) => task });
  const installed = () => [...buckets.get(names.STATIC).keys()].map((url) => new URL(url).pathname);
  return { fetch, open, request, seed, clear, install, installed };
}

// Preserve the final response's redirected flag across the worker's clone.
function redirected() {
  return Object.defineProperties(new Response('after redirect'), {
    redirected: { value: true },
    clone: { value: redirected },
  });
}

it('fetches the install set anonymously and retains only reusable responses', async () => {
  const w = worker();
  w.fetch.mockImplementation(async (path) => {
    if (path === '/') return new Response('member', { headers: { Vary: 'Cookie' } });
    if (path === '/offline')
      return new Response('session', { headers: { 'Cache-Control': 'no-store' } });
    if (path === '/site.webmanifest') return redirected();
    return new Response(
      path,
      path === '/offline-fallback' ? { headers: { 'Content-Type': 'text/html' } } : {},
    );
  });
  await w.install();
  for (const [, init] of w.fetch.mock.calls) {
    expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error' });
  }
  const installed = w.installed();
  expect(installed).toContain('/offline-fallback');
  expect(w.fetch.mock.calls.some(([path]) => path.endsWith('.html'))).toBe(false);
  expect(installed).toContain('/favicon.svg');
  expect(installed).not.toContain('/');
  expect(installed).not.toContain('/offline');
  expect(installed).not.toContain('/site.webmanifest');
  w.fetch.mockImplementation(offline);
  expect(await (await w.request('/shop')).text()).toBe('/offline-fallback');
});

it('serves a cold offline logo from install storage without relying on an HTTP or media hit', async () => {
  const w = worker();
  w.fetch.mockImplementation(async (path) =>
    path === '/offline-fallback'
      ? new Response(readFileSync('public/offline-fallback.html'), {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      : new Response(path),
  );
  await w.seed('STATIC', '/offline-fallback.html', new Response('previous'));
  await w.install();
  w.fetch.mockImplementation(offline);
  await w.clear();
  const shell = await (await w.request('/shop')).text();
  const logo = shell.match(/<img src="([^"]+)"/)[1];
  expect(logo).toBe('/brand/lha-mark-white.png');
  expect(await (await w.request(logo, { mode: 'no-cors' })).text()).toBe(logo);
});

it.each([
  [
    'cookie-dependent',
    '/offline-fallback',
    () => new Response('A', { headers: { Vary: 'Cookie' } }),
  ],
  [
    'private',
    '/offline-fallback',
    () => new Response('A', { headers: { 'Cache-Control': 'private' } }),
  ],
  ['redirected', '/offline-fallback', redirected],
  ['wrong MIME', '/offline-fallback', () => Response.json({})],
  [
    'SPA rewrite',
    '/offline-fallback',
    () =>
      new Response('<script src="app.js"></script>', {
        headers: { 'Content-Type': 'text/html' },
      }),
  ],
  ['unavailable', '/favicon.svg', () => new Response(null, { status: 503 })],
  ['network failure', '/site.webmanifest', offline],
])('keeps a previous fallback intact when the install asset is %s', async (_, asset, reply) => {
  const w = worker();
  await w.seed('STATIC', '/offline-fallback', new Response('previous'));
  w.fetch.mockImplementation(async (path) => (path === asset ? reply() : new Response('next')));
  await expect(w.install()).rejects.toThrow();
  expect(w.installed()).toEqual(['/offline-fallback']);
  w.fetch.mockImplementation(offline);
  expect(await (await w.request('/shop')).text()).toBe('previous');
});

it.each([
  [
    'no-cache',
    () => new Response('A', { headers: { 'Cache-Control': 'max-age=0, No-Cache="X-ID"' } }),
  ],
  ['private', () => new Response('A', { headers: { 'Cache-Control': 'PRIVATE, max-age=10' } })],
  ['no-store', () => new Response('A', { headers: { 'Cache-Control': 'no-store' } })],
  ['Cookie', () => new Response('A', { headers: { Vary: 'Accept-Encoding, cOOkIe' } })],
  ['Authorization', () => new Response('A', { headers: { Vary: 'accept, AUTHORIZATION' } })],
  ['wildcard', () => new Response('A', { headers: { Vary: '*' } })],
  ['redirected final document', redirected],
  ['partial', () => new Response('A', { status: 206 })],
  ['failed', () => new Response('A', { status: 503 })],
])('never replays a %s document to the next offline visitor', async (_, reply) => {
  const w = worker();
  await w.seed('STATIC', '/offline-fallback', new Response('generic'));
  const response = reply();
  w.fetch.mockResolvedValueOnce(response);
  expect(await w.request('/shop')).toBe(response);
  expect(await (await w.request('/shop')).text()).toBe('generic');
});

it.each([
  '/auth/callback',
  '/account',
  '/checkout/success',
  '/checkout/cancelled',
  '/order-tracking/LH-ORD-0000012',
  '/orders',
  '/api/customer?action=session',
  '/api/center-vision-order-lookup',
  '/search?q=private',
])('keeps %s network-only across an account switch and an outage', async (path) => {
  const w = worker();
  w.fetch.mockResolvedValueOnce(new Response('A')).mockResolvedValueOnce(new Response('B'));
  for (const visitor of ['A', 'B']) {
    const response = await w.request(path);
    expect(await response.text()).toBe(visitor);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(w.fetch.mock.lastCall[1].cache).toBe('no-store');
  }
  await expect(w.request(path)).rejects.toThrow('offline');
  expect(w.open).not.toHaveBeenCalled();
});

it.each([
  ['/products/tee', 'navigate', 'PAGES'],
  ['/assets/app.js', 'cors', 'STATIC'],
  ['/media/player.webp', 'cors', 'MEDIA'],
])('cannot use or populate the public %s entry with Authorization', async (path, mode, bucket) => {
  const w = worker();
  await w.seed(bucket, path, new Response('anonymous'));
  w.open.mockClear();
  const options = { mode, headers: { Authorization: 'Bearer fixture' } };
  w.fetch.mockResolvedValueOnce(new Response('member'));
  expect(await (await w.request(path, options)).text()).toBe('member');
  expect(w.fetch.mock.lastCall[1].cache).toBe('no-store');
  await expect(w.request(path, options)).rejects.toThrow('offline');
  expect(w.open).not.toHaveBeenCalled();
  expect(await (await w.request(path, { mode })).text()).toBe('anonymous');
});

it('does not confuse a query navigation with its anonymous document offline', async () => {
  const w = worker();
  await w.seed('STATIC', '/offline-fallback', new Response('generic'));
  w.fetch
    .mockResolvedValueOnce(new Response('public'))
    .mockResolvedValueOnce(new Response('query'));
  expect(await (await w.request('/shop')).text()).toBe('public');
  expect(await (await w.request('/shop?campaign=fixture')).text()).toBe('query');
  expect(w.fetch.mock.lastCall[1].cache).toBe('no-store');
  expect(await (await w.request('/shop?campaign=fixture')).text()).toBe('generic');
  expect(await (await w.request('/shop')).text()).toBe('public');
});

it.each([
  ['/assets/app.js?v=trial', { mode: 'cors' }],
  ['https://another.example/shop', {}],
  ['/api/customer?action=login', { method: 'POST', mode: 'cors' }],
  ['/media/player.webp', { mode: 'cors', headers: { Range: 'bytes=0-32' } }],
])('leaves %s to the browser without touching CacheStorage', async (path, options) => {
  const w = worker();
  expect(await w.request(path, options)).toBeUndefined();
  expect(w.fetch).not.toHaveBeenCalled();
  expect(w.open).not.toHaveBeenCalled();
});

it.each([
  ['private', new Response('private', { headers: { 'Cache-Control': 'private' } })],
  ['cookie', new Response('cookie', { headers: { Vary: 'Cookie' } })],
  ['redirected', redirected()],
])('rejects a %s offline fallback already present in the install cache', async (_, response) => {
  const w = worker();
  await w.seed('STATIC', '/offline-fallback', response);
  expect((await w.request('/shop')).type).toBe('error');
});

it('clears public pages and media but preserves the packaged fallback and scripts', async () => {
  const w = worker();
  await w.seed('STATIC', '/offline-fallback', new Response('generic'));
  await w.seed('STATIC', '/assets/app.js', new Response('script'));
  await w.seed('PAGES', '/shop', new Response('catalog'));
  await w.seed('MEDIA', '/images/photo.webp', new Response('photo'));
  await w.clear();
  expect(await (await w.request('/shop')).text()).toBe('generic');
  expect(await (await w.request('/assets/app.js', { mode: 'cors' })).text()).toBe('script');
  await expect(w.request('/images/photo.webp', { mode: 'cors' })).rejects.toThrow('offline');
});

it('keeps the fallback in install storage without lending its HTTP policy to a different URL', async () => {
  const w = worker();
  const body = readFileSync('public/offline-fallback.html', 'utf8');
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=600',
    'Content-Security-Policy': "default-src 'self'",
    'Content-Encoding': 'gzip',
    'Content-Length': '308',
    ETag: '"shell"',
  };
  await w.seed('STATIC', '/offline-fallback', new Response(body, { headers }));
  w.fetch.mockImplementation(offline);
  for (const url of ['/faq?lang=ar', '/help']) {
    const response = await w.request(url);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toBe(
      headers['Content-Security-Policy'],
    );
    expect(response.headers.get('content-type')).toBe(headers['Content-Type']);
    for (const header of ['content-encoding', 'content-length', 'etag'])
      expect(response.headers.has(header)).toBe(false);
    expect(await response.text()).toBe(body);
    expect(w.installed()).toContain('/offline-fallback');
  }
  const live = new Response('current FAQ');
  w.fetch.mockResolvedValueOnce(live);
  expect(await w.request('/faq?lang=ar')).toBe(live);
});

it('rejects extra fallback scripts even when the installed retry handler is present', async () => {
  const w = worker();
  const original = readFileSync('public/offline-fallback.html', 'utf8');
  w.fetch.mockImplementation(async (path) =>
    path === '/offline-fallback'
      ? new Response(original + '<script src="/assets/unapproved.js"></script>', {
          headers: { 'Content-Type': 'text/html' },
        })
      : new Response(path),
  );
  await expect(w.install()).rejects.toThrow('Invalid offline fallback');
});
