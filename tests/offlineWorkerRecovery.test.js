// @vitest-environment node
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';

const worker = readFileSync('public/sw.js', 'utf8');
const origin = 'https://example.invalid';
const url = (request) => new URL(request.url ?? request, origin).href;
function fixture({ preWrite } = {}) {
  const buckets = new Map();
  const handlers = {};
  const fetch = vi.fn().mockRejectedValue(new Error('offline'));
  const clients = { claim: vi.fn() };
  const open = async (name) => {
    if (!buckets.has(name)) buckets.set(name, new Map());
    const data = buckets.get(name);
    return {
      match: async (r) => data.get(url(r))?.clone(),
      put: async (r, value) => {
        await preWrite?.(url(r));
        data.set(url(r), value);
      },
      keys: async () => [...data.keys()].map((key) => new Request(key)),
      delete: async (r) => data.delete(url(r)),
    };
  };
  const caches = {
    open,
    keys: async () => [...buckets.keys()],
    delete: async (name) => buckets.delete(name),
  };
  const names = vm.runInNewContext(worker + '\n;({STATIC,MEDIA,PAGES})', {
    self: { addEventListener: (name, fn) => (handlers[name] = fn), clients },
    caches,
    fetch,
    URL,
    Response,
    Headers,
    setTimeout,
    clearTimeout,
    AbortController,
    location: { origin },
  });
  const cache = (bucket) => open(names[bucket]);
  async function request(path, mode = 'navigate', onResponse) {
    const tasks = [];
    let result;
    handlers.fetch({
      request: { url: url(path), method: 'GET', mode, headers: new Headers() },
      waitUntil: (p) => tasks.push(p),
      respondWith: (p) => {
        result = p;
      },
    });
    const response = await result;
    onResponse?.(response);
    await Promise.all(tasks);
    return response;
  }
  const lifecycle = (type) => handlers[type]({ waitUntil: (p) => p });
  const clear = () =>
    handlers.message({ data: { type: 'CLEAR_SAFE_CACHES' }, waitUntil: (p) => p });
  return { request, fetch, cache, clear, lifecycle, clients, caches };
}

it.each(['/assets/app-12345678.js', '/assets/theme-12345678.css', '/images/product.webp'])(
  'recovers %s after a server returned the SPA document for a missing resource',
  async (path) => {
    const w = fixture();
    const response = new Response('<html>fallback</html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    const bucket = await w.cache(path.startsWith('/images') ? 'MEDIA' : 'STATIC');
    await bucket.put(path, response.clone());
    w.fetch.mockResolvedValueOnce(response).mockResolvedValueOnce(new Response('correct'));
    await w.request(path, 'cors');
    expect(await bucket.match(path)).toBeUndefined();
    expect(await (await w.request(path, 'cors')).text()).toBe('correct');
    expect(w.fetch).toHaveBeenCalledTimes(2);
  },
);

it.each([{ 'Cache-Control': 'no-store' }, { Vary: 'Cookie' }, { 'Cache-Control': 'private' }])(
  'withdraws a cached page after its upstream policy changes to %o',
  async (headers) => {
    const w = fixture();
    const pages = await w.cache('PAGES');
    await pages.put('/shop', new Response('old'));
    await (await w.cache('STATIC')).put('/offline-fallback', new Response('safe'));
    w.fetch.mockResolvedValueOnce(new Response('current', { headers }));
    expect(await (await w.request('/shop')).text()).toBe('current');
    expect(await (await w.request('/shop')).text()).toBe('safe');
    expect(await pages.match('/shop')).toBeUndefined();
  },
);

it('keeps the last public response when the network returns a transient server error', async () => {
  const w = fixture();
  await (await w.cache('PAGES')).put('/shop', new Response('old'));
  w.fetch.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
  expect((await w.request('/shop')).status).toBe(503);
  expect(await (await w.request('/shop')).text()).toBe('old');
});

it.each([
  ['/shop', 'navigate', 'PAGES'],
  ['/media/tee.webp', 'cors', 'MEDIA'],
])('prevents an unfinished read of %s from reversing a cache clear', async (path, mode, name) => {
  const w = fixture();
  const pending = Promise.withResolvers();
  w.fetch.mockReturnValueOnce(pending.promise);
  const first = w.request(path, mode);
  await vi.waitFor(() => expect(w.fetch).toHaveBeenCalledTimes(1));
  await w.clear();
  pending.resolve(new Response('prior'));
  expect(await (await first).text()).toBe('prior');
  const bucket = await w.cache(name);
  expect(await bucket.match(path)).toBeUndefined();
  w.fetch.mockResolvedValueOnce(new Response('new'));
  expect(await (await w.request(path, mode)).text()).toBe('new');
  expect(await (await bucket.match(path)).text()).toBe('new');
});

it('bounds accumulated script generations without evicting the offline shell', async () => {
  const w = fixture();
  const scripts = await w.cache('STATIC');
  await scripts.put('/offline-fallback', new Response('shell'));
  const chunk = new Response('chunk');
  for (let index = 0; index < 512; index++)
    await scripts.put('/assets/index-' + String(index).padStart(8, '0') + '.js', chunk);
  await w.lifecycle('activate');
  expect(w.clients.claim).toHaveBeenCalledOnce();
  expect((await scripts.keys()).length).toBeLessThan(512);
  expect(await (await scripts.match('/offline-fallback')).text()).toBe('shell');
  expect(await scripts.match('/assets/index-00000000.js')).toBeUndefined();
  expect(await (await scripts.match('/assets/index-00000511.js')).text()).toBe('chunk');
});

it('purges a previously stored private response instead of leaving it on disk', async () => {
  const w = fixture();
  const scripts = await w.cache('STATIC');
  await scripts.put(
    '/offline-fallback',
    new Response('private', { headers: { Vary: 'Authorization' } }),
  );
  expect((await w.request('/shop')).type).toBe('error');
  expect(await scripts.match('/offline-fallback')).toBeUndefined();
});

it('does not replace the previous fallback if installing another core asset exhausts quota', async () => {
  const w = fixture({
    preWrite: (path) => {
      if (path.endsWith('/favicon.svg')) throw new DOMException('full', 'QuotaExceededError');
    },
  });
  const scripts = await w.cache('STATIC');
  await scripts.put('/offline-fallback', new Response('working'));
  w.fetch.mockImplementation(
    async (path) =>
      new Response(
        'replacement',
        path === '/offline-fallback' ? { headers: { 'Content-Type': 'text/html' } } : {},
      ),
  );
  await expect(w.lifecycle('install')).rejects.toMatchObject({ name: 'QuotaExceededError' });
  expect(await (await scripts.match('/offline-fallback')).text()).toBe('working');
});

it('activates the already installed worker even when cache cleanup is temporarily denied', async () => {
  const w = fixture();
  vi.spyOn(w.caches, 'keys').mockRejectedValueOnce(new DOMException('disabled', 'SecurityError'));
  await w.lifecycle('activate');
  expect(w.clients.claim).toHaveBeenCalledOnce();
});

it('delivers a fresh script while the browser is still persisting its offline copy', async () => {
  const write = Promise.withResolvers();
  const w = fixture({ preWrite: () => write.promise });
  const script = new Response('main', { headers: { 'Content-Type': 'text/javascript' } });
  w.fetch.mockResolvedValueOnce(script);
  const onResponse = vi.fn();
  const pending = w.request('/assets/main-12345678.js', 'cors', onResponse);
  try {
    await vi.waitFor(() => expect(onResponse).toHaveBeenCalledWith(script), { timeout: 300 });
  } finally {
    write.resolve();
    await pending;
  }
  expect(await (await (await w.cache('STATIC')).match('/assets/main-12345678.js')).text()).toBe(
    'main',
  );
});

it.each(['internal error', 'network response', 'stalled fetch'])(
  'recovers one failed public reconnect after %s without losing the requested URL',
  async (kind) => {
    vi.useFakeTimers();
    try {
      const w = fixture();
      const path = '/faq?lang=ar&offline-check=1';
      await (await w.cache('STATIC')).put('/offline-fallback', new Response('offline'));
      expect(await (await w.request(path)).text()).toBe('offline');
      if (kind === 'internal error') w.fetch.mockRejectedValueOnce(new TypeError('Internal error'));
      if (kind === 'network response') w.fetch.mockResolvedValueOnce(Response.error());
      if (kind === 'stalled fetch') w.fetch.mockImplementationOnce(() => new Promise(() => {}));
      w.fetch.mockResolvedValueOnce(new Response('reconnected'));
      const request = w.request(path);
      await vi.advanceTimersByTimeAsync(2100);
      expect(await (await request).text()).toBe('reconnected');
      expect(w.fetch).toHaveBeenCalledTimes(3);
      for (const [input, options] of w.fetch.mock.calls.slice(1)) {
        expect(input).toBe(origin + path);
        expect(options).toMatchObject({
          credentials: 'omit',
          cache: 'no-store',
          mode: 'same-origin',
          redirect: 'error',
        });
      }
      expect(w.fetch.mock.calls[1][1].signal.aborted).toBe(kind === 'stalled fetch');
      expect(await (await w.cache('PAGES')).keys()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  },
);
it('bounds failed reconnects and never transparently retries private or unrelated paths', async () => {
  const w = fixture();
  await (await w.cache('STATIC')).put('/offline-fallback', new Response('offline'));
  expect(await (await w.request('/shop')).text()).toBe('offline');
  expect(await (await w.request('/shop')).text()).toBe('offline');
  expect(w.fetch).toHaveBeenCalledTimes(3);
  await expect(w.request('/checkout')).rejects.toThrow('offline');
  expect(w.fetch).toHaveBeenCalledTimes(4);
  expect(await (await w.request('/help')).text()).toBe('offline');
  expect(w.fetch).toHaveBeenCalledTimes(5);
});

it.each(['stalled', 'aborted'])(
  'keeps a %s public HTML body inside the reconnect deadline after headers arrive',
  async (kind) => {
    vi.useFakeTimers();
    try {
      const w = fixture();
      const path = '/faq?offline-check=1';
      await (await w.cache('STATIC')).put('/offline-fallback', new Response('offline'));
      expect(await (await w.request(path)).text()).toBe('offline');
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('<html>partial'));
          if (kind === 'aborted') controller.error(new TypeError('disconnected'));
        },
      });
      const headers = {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'",
        'Content-Encoding': 'gzip',
        'Content-Length': '12',
        'Cache-Control': 'no-store',
      };
      const fresh = new Response('<html>FAQ</html>', { headers });
      w.fetch.mockResolvedValueOnce(new Response(stream, { headers })).mockResolvedValueOnce(fresh);
      const opening = w.request(path);
      await vi.advanceTimersByTimeAsync(2100);
      expect(w.fetch).toHaveBeenCalledTimes(3);
      const page = await opening;
      expect(page).not.toBe(fresh);
      expect(await page.text()).toBe('<html>FAQ</html>');
      expect(page.headers.get('content-security-policy')).toBe("default-src 'self'");
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(page.headers.has('content-length')).toBe(false);
      expect(page.headers.has('content-encoding')).toBe(false);
      expect(w.fetch.mock.calls[1][1].signal.aborted).toBe(kind === 'stalled');
      expect(await (await w.cache('PAGES')).keys()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  },
);
