// @vitest-environment node
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { protectEntry, rescueHash } from '../scripts/entry-rescue.mjs';

const entry = '<script type="module" crossorigin src="/assets/index-1234abcd.js"></script>';
const config = (value) => ({
  headers: [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value }] }],
});

it('fails the build if the script pin or unambiguous local entry is missing', () => {
  expect(() => protectEntry(entry, config("script-src 'self'"))).toThrow(/pin/);
  const deployment = config('script-src ' + rescueHash);
  expect(() => protectEntry(entry + entry, deployment)).toThrow(/exactly one/);
  expect(() => protectEntry(entry.replace('/assets/', '//other.example/'), deployment)).toThrow(
    /exactly one/,
  );
});

function load({
  search = '',
  hash = '',
  content = false,
  forms = [],
  saved = null,
  denied = false,
  online = true,
} = {}) {
  const location = {
    origin: 'https://site.example',
    href: 'https://site.example/checkout' + search + hash,
    search,
    hash,
    replace: vi.fn(),
  };
  const events = new Map();
  const fetch = vi.fn().mockResolvedValue({ ok: true });
  class Link {
    constructor(href, origin) {
      this.rel = 'modulepreload';
      this.href = origin + href;
      this.getAttribute = () => href;
    }
  }
  const script = {
    src: location.origin + '/assets/index-1234abcd.js',
    getAttribute: () => '/assets/index-1234abcd.js',
  };
  const navigator = { onLine: online };
  const page = protectEntry(entry, config('script-src ' + rescueHash));
  const code = page.slice('<script>'.length, page.indexOf('</script>'));
  runInNewContext(code, {
    location,
    navigator,
    AbortController,
    HTMLScriptElement: Object,
    HTMLLinkElement: Link,
    fetch,
    clearTimeout: vi.fn(),
    document: {
      readyState: 'interactive',
      forms,
      querySelector: () => script,
      getElementById: () => ({ hasChildNodes: () => content }),
    },
    addEventListener: (name, listener) => events.set(name, listener),
    removeEventListener: (name) => events.delete(name),
    setTimeout: (fn) => events.set('timer', fn),
    sessionStorage: {
      getItem: () => saved,
      setItem: (_, value) => {
        if (denied) throw new Error('denied');
        saved = value;
      },
    },
  });
  events.get('error')({ target: script, isTrusted: true });
  const preload = (path, origin = location.origin, isTrusted = true) =>
    events.get('error')({ target: new Link(path, origin), isTrusted });
  return { events, location, navigator, preload, fetch };
}

it.each([
  { search: '?token=secret' },
  { hash: '#fragment' },
  { content: true },
  { forms: [{}] },
  { saved: '1' },
  { denied: true },
])('never replaces a restricted or previously retried document %j', (options) => {
  const { events, location } = load(options);
  events.get('timer')();
  expect(location.replace).not.toHaveBeenCalled();
});

it('recovers once on reconnect unless document input intervened', () => {
  for (const interrupted of [false, true]) {
    const { events, location, navigator } = load({ online: false });
    events.get('timer')();
    expect(location.replace).not.toHaveBeenCalled();
    if (interrupted) events.get('input')();
    navigator.onLine = true;
    events.get('online')();
    events.get('online')();
    expect(location.replace).toHaveBeenCalledTimes(interrupted ? 0 : 1);
    if (!interrupted) expect(location.replace).toHaveBeenCalledWith(location.href);
  }
});

it('revalidates only failed local build preloads, once each, then rechecks navigation safety', async () => {
  const { events, location, preload, fetch } = load();
  preload('/assets/react-1234abcd.js');
  preload('/assets/react-1234abcd.js');
  preload('/assets/helmet-4455cdef.js', 'https://other.example');
  preload('/assets/helmet-4455cdef.js', location.origin, false);
  preload('/assets/helmet-4455cdef.js?token=secret');
  preload('/api/customer');
  events.get('timer')();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    location.origin + '/assets/react-1234abcd.js',
    expect.objectContaining({ cache: 'reload', redirect: 'error' }),
  );
  location.hash = '#new';
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(location.replace).not.toHaveBeenCalled();
});
