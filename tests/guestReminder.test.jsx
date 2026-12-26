import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import GuestReminder from '../src/components/account/GuestReminder';
import lookup from '../api/center-vision-order-lookup.js';

vi.mock('../src/context/LanguageContext', () => ({
  useLanguage: () => ({ lang: 'en', pick: (value) => value.en }),
}));
const ref = 'LHA-E-000123';
const token = 'x'.repeat(43);
const link = '#guest_renewal=' + ref + '.' + token;
const state = { revision: 0, closed: false, enabled: false, endDate: '2030-01-01T00:00:00Z' };
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

it('does not request a reminder on link open, strips the URL and supports withdrawal', async () => {
  history.replaceState(null, '', '/order-tracking' + link);
  const call = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...state, ok: true }))
    .mockResolvedValueOnce(Response.json({ ...state, ok: true, enabled: true, revision: 1 }))
    .mockResolvedValueOnce(Response.json({ ...state, ok: true, revision: 2 }));
  vi.stubGlobal('fetch', call);
  render(<GuestReminder link={link} />);
  fireEvent.click(await screen.findByText('Email me once'));
  fireEvent.click(await screen.findByText('Cancel reminder'));
  expect(await screen.findByText('Reminders are off.')).toBeInTheDocument();
  expect(location.hash).toBe('');
  expect(
    call.mock.calls.map(([url, options]) => {
      expect(url).not.toContain(token);
      expect(options).toMatchObject({
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      return JSON.parse(options.body).guestReminder;
    }),
  ).toEqual([
    { ref, token, action: 'read' },
    { ref, token, action: 'request', language: 'en', revision: 0 },
    { ref, token, action: 'withdraw', revision: 1 },
  ]);
});

it('requires a confirmed state and refreshes without replaying an uncertain change', async () => {
  const call = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ...state, ok: true }))
    .mockResolvedValueOnce(Response.json({ ...state, ok: true }))
    .mockResolvedValueOnce(Response.json({ ...state, ok: true, closed: true }));
  vi.stubGlobal('fetch', call);
  render(<GuestReminder link={link} />);
  fireEvent.click(await screen.findByText('Email me once'));
  fireEvent.click(await screen.findByText('Refresh status'));
  expect(await screen.findByText(/already been processed/)).toBeInTheDocument();
  expect(call).toHaveBeenCalledTimes(3);
});

it('rejects invalid links before calling any service', async () => {
  const call = vi.fn();
  vi.stubGlobal('fetch', call);
  render(<GuestReminder link={link + '-bad'} />);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(call).not.toHaveBeenCalled();
});

it.each([
  [200, { ...state, secret: 'private' }, 200],
  [200, { ...state, enabled: true, closed: true }, 502],
  [200, { ...state, endDate: 'invalid' }, 502],
  [200, { ...state, revision: -1 }, 502],
  [200, null, 503],
  [404, {}, 404],
  [409, {}, 409],
  [500, {}, 503],
])(
  'isolates the private guest proxy and filters central responses %#',
  async (status, data, expected) => {
    const call = vi.fn().mockResolvedValueOnce(Response.json(data, { status }));
    vi.stubGlobal('fetch', call);
    const res = {
      setHeader: vi.fn(),
      status(code) {
        this.code = code;
        return this;
      },
      json(body) {
        this.body = body;
      },
    };
    const guestReminder = { ref, token, action: 'read' };
    await lookup({ method: 'POST', body: { guestReminder, email: 'forged@example.test' } }, res);
    expect(res.code).toEqual(expected);
    expect(res.body).toEqual(expected === 200 ? { ...state, ok: true } : { ok: false });
    expect(res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      expect.stringContaining('no-store'),
    );
    expect(JSON.parse(call.mock.calls[0][1].body)).toEqual(guestReminder);
  },
);
