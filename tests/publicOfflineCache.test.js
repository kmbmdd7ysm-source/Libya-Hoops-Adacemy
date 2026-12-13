import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';
const source = readFileSync('public/sw.js', 'utf8');
function worker(reply) {
  const listeners = {},
    origin = 'https://academy.example',
    cache = { put: vi.fn(), match: vi.fn(), keys: async () => [] };
  const caches = {
    open: async () => cache,
    keys: async () => ['lha-v8-central-accounts-pages', 'other-app-pages'],
    delete: vi.fn(),
  };
  const fetch = vi.fn(async () => reply);
  vm.runInNewContext(source, {
    self: {
      addEventListener: (name, fn) => (listeners[name] = fn),
      clients: { claim: async () => {} },
    },
    caches,
    location: { origin },
    fetch,
    URL,
    Headers,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  async function request(path, mode = 'navigate', headers = {}, cache = 'default') {
    const waits = [];
    let response;
    listeners.fetch({
      request: { url: origin + path, method: 'GET', mode, cache, headers: new Headers(headers) },
      waitUntil: (p) => waits.push(p),
      respondWith: (p) => {
        response = p;
      },
    });
    const value = await response;
    await Promise.all(waits);
    return value;
  }
  return {
    cache,
    caches,
    request,
    fetch,
    activate: () => listeners.activate({ waitUntil: (p) => p }),
  };
}
it('only stores public successful documents and preserves other applications’ caches', async () => {
  const response = new Response('public');
  const w = worker(response);
  expect(await w.request('/shop')).toBe(response);
  expect(w.cache.put).toHaveBeenCalledTimes(1);
  w.fetch.mockImplementation(async () => response.clone());
  for (const path of [
    '/account',
    '/cart',
    '/checkout',
    '/order-tracking/LH-ORD-0000001',
    '/orders',
    '/favorites',
    '/compare',
    '/search?q=fixture',
    '/api/customer',
    '/unknown',
  ]) {
    const result = await w.request(path);
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(await result.text()).toBe('public');
    expect(w.fetch.mock.lastCall[1]).toEqual({ cache: 'no-store' });
  }
  w.fetch.mockResolvedValue(response);
  expect(await w.request('/shop?color=red')).toBe(response);
  expect(w.cache.put).toHaveBeenCalledTimes(1);
  await w.activate();
  expect(w.caches.delete.mock.calls).toEqual([['lha-v8-central-accounts-pages']]);
});
it.each([
  { 'cache-control': 'private' },
  { 'cache-control': 'no-store' },
  { vary: 'Cookie' },
  { vary: 'Authorization' },
])('honors private response headers %o', async (headers) => {
  const w = worker(new Response('body', { headers }));
  await w.request('/shop');
  expect(w.cache.put).not.toHaveBeenCalled();
});
it('bypasses range and authenticated requests and serves online content if the cache is full', async () => {
  const res = new Response('public'),
    w = worker(res);
  expect(await w.request('/media/photo.webp', 'cors', { range: 'bytes=0-1' })).toBeUndefined();
  const secured = await w.request('/shop', 'navigate', { authorization: 'fixture' });
  expect(secured.headers.get('cache-control')).toBe('private, no-store');
  expect(w.fetch.mock.lastCall[1]).toEqual({ cache: 'no-store' });
  w.cache.put.mockRejectedValue(new Error('quota'));
  expect(await w.request('/shop')).toBe(res);
});

it('leaves an explicitly network-only customer read with the browser', async () => {
  const w = worker(new Response('fixture'));
  expect(await w.request('/api/customer', 'cors', {}, 'no-store')).toBeUndefined();
  expect(w.fetch).not.toHaveBeenCalled();
  expect(w.cache.put).not.toHaveBeenCalled();
});

it('keeps existing network-only responses and redirects intact', async () => {
  const res = new Response('sensitive', { headers: { 'Cache-Control': 'private, no-store' } });
  const w = worker(res);
  expect(await w.request('/account')).toBe(res);
  expect(await w.request('/api/customer', 'cors')).toBe(res);
  const redirect = Response.redirect('https://academy.example/account');
  expect(await worker(redirect).request('/checkout')).toBe(redirect);
  expect(w.cache.put).not.toHaveBeenCalled();
});
it('does not fetch both homepage posters while installing the offline worker', () => {
  const core = source.match(/const CORE = (\[[^;]+\]);/)[1];
  expect(core).toContain('/offline-fallback.html');
  expect(core).not.toContain('lha-hero-poster');
});
