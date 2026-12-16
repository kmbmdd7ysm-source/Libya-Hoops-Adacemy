import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sharePublicRead } from '../server/public-read';
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('keeps isolated reads immediate and joins a burst before fetching a new value', async () => {
  let value = 1;
  const fetch = vi.fn(async () => Response.json({ value }));
  const read = sharePublicRead(fetch, (res) => res.json());
  for (let i = 0; i < 8; i++) expect(await read()).toEqual({ value: 1 });
  const burst = Array.from({ length: 400 }, () => read());
  await vi.advanceTimersByTimeAsync(599);
  expect(fetch).toHaveBeenCalledTimes(8);
  value = 2;
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(9);
  expect(await Promise.all(burst)).toEqual(Array(400).fill({ value: 2 }));
});

it.each(['60', new Date('2030-01-01T00:01:00Z').toUTCString(), 'invalid'])(
  'preserves a busy response and resumes on a fresh request after %s',
  async (retryAfter) => {
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const { default: handle } = await import('../api/center-vision-inventory');
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { 'Retry-After': retryAfter } }),
      )
      .mockResolvedValueOnce(Response.json({ authority: 'not-enabled', variants: [] }));
    vi.stubGlobal('fetch', fetch);
    const read = () =>
      handle(
        { method: 'GET' },
        {
          headers: {},
          setHeader(name, value) {
            this.headers[name] = value;
          },
          status(code) {
            this.code = code;
            return this;
          },
          json(body) {
            return { code: this.code, retry: this.headers['Retry-After'], body };
          },
        },
      );
    expect(await read()).toMatchObject({ code: 503, retry: '60', body: { ok: false } });
    await vi.advanceTimersByTimeAsync(59001);
    const queued = await Promise.all(Array.from({ length: 50 }, read));
    expect(queued.every((r) => r.code === 503 && r.retry === '1')).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await read()).toMatchObject({ code: 200, body: { ok: true, authority: 'not-enabled' } });
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

it.each([
  [400, 502, 'invalid_inventory_response'],
  [503, 503, 'inventory_unavailable'],
  [504, 503, 'inventory_unavailable'],
])(
  'distinguishes a rejected central inventory from temporary %i errors',
  async (status, code, error) => {
    const { default: inventory } = await import('../api/center-vision-inventory');
    const fetch = vi.fn().mockResolvedValue(Response.json({ internal: 'not-public' }, { status }));
    vi.stubGlobal('fetch', fetch);
    const read = async () => {
      const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() };
      await inventory({ method: 'GET' }, res);
      expect(res.status).toHaveBeenCalledWith(code);
      expect(res.json).toHaveBeenCalledWith({ ok: false, error });
    };
    await Promise.all([read(), read()]);
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);
