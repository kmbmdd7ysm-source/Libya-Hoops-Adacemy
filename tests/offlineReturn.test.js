// @vitest-environment node
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync('public/assets/offline-return.js', 'utf8');
const path = '/faq?offline-check=1';

function offline(fetch) {
  const location = { pathname: '/faq', href: 'https://academy.example' + path };
  let click;
  const retry = {
    addEventListener: (_, handler) => {
      click = handler;
    },
  };
  const sheet = { remove: vi.fn() };
  const append = vi.fn(() => sheet.onerror());
  const document = { querySelector: () => retry, createElement: () => sheet, head: { append } };
  vm.runInNewContext(source, {
    document,
    location,
    fetch,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  return { retry: () => click({ preventDefault: vi.fn() }), append, location };
}

it('recovers a WebKit transport rejection on the same public URL once, coalescing clicks', async () => {
  const body =
    '<script type="module" crossorigin src="/assets/index-abcdefgh.js"></script><link rel="stylesheet" crossorigin href="/assets/index-abcdefgh.css">';
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Load failed'))
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/html' } }));
  const { retry, append, location } = offline(fetch);
  await Promise.all([retry(), retry()]);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [url, opts] of fetch.mock.calls) {
    expect(url).toBe(location.href);
    expect(opts).toMatchObject({
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      mode: 'same-origin',
    });
    expect(opts.method ?? 'GET').toBe('GET');
  }
  expect(fetch.mock.calls[0][1].signal).toBe(fetch.mock.calls[1][1].signal);
  expect(append).toHaveBeenCalledTimes(1);
});
it('stops on a second network failure and never replays HTTP failures or obsolete paths', async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError('Load failed'));
  const { retry, append, location } = offline(fetch);
  await retry();
  expect(fetch).toHaveBeenCalledTimes(2);
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await retry();
  expect(fetch).toHaveBeenCalledTimes(3);
  const pending = retry();
  location.href = 'https://academy.example/account';
  await pending;
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(append).not.toHaveBeenCalled();
});
