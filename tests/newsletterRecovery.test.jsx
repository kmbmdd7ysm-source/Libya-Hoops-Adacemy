import { StrictMode } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Newsletter from '../src/components/common/Newsletter';
import { LanguageProvider } from '../src/context/LanguageContext';
import storefront from '../api/storefront';

const id = 'INQ-0000075';
const token = 'p'.repeat(43);
const link = (action) => id + '.' + action + '.' + token;
const request = vi.fn();
const ok = (state) => Response.json({ ok: true, state });
const reconnect = () => window.dispatchEvent(new Event('online'));
function show(value) {
  history.replaceState(
    { source: 1 },
    '',
    '/?from=mail#keep=on' + (value ? '&newsletter_action=' + value : ''),
  );
  return render(
    <StrictMode>
      <LanguageProvider>
        <Newsletter />
      </LanguageProvider>
    </StrictMode>,
  );
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  history.replaceState({}, '', '/');
});

it.each([
  ['confirm', 'ACTIVE'],
  ['cancel', 'WITHDRAWN'],
])(
  'recovers a lost %s acknowledgement once using only the original link',
  async (action, state) => {
    request.mockRejectedValueOnce(Error('reply lost')).mockResolvedValueOnce(ok(state));
    const ui = show(link(action));
    await act(async () => {});
    expect(ui.getByRole('alert')).toBeInTheDocument();
    expect(request).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(2500));
    expect(ui.getByRole('status')).toBeInTheDocument();
    expect(location.hash).toBe('#keep=on');
    expect(location.search).toBe('?from=mail');
    expect(history.state).toEqual({ source: 1 });
    await act(async () => {
      reconnect();
    });
    expect(request).toHaveBeenCalledTimes(2);
    for (const [url, init] of request.mock.calls) {
      expect(url).toBe('/api/storefront?action=newsletter-action');
      expect(JSON.parse(init.body)).toEqual({ id, token, action });
      expect(init).toMatchObject({
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'strict-origin',
      });
    }
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(token);
  },
);

it.each([400, 410])(
  'forgets invalid or expired links after %s, including on reconnect',
  async (status) => {
    request.mockResolvedValueOnce(new Response(null, { status }));
    const ui = show(link('confirm'));
    await act(async () => {});
    expect(ui.getByRole('alert')).toBeInTheDocument();
    expect(location.hash).toBe('#keep=on');
    await act(async () => {
      reconnect();
      await vi.advanceTimersByTimeAsync(100000);
    });
    expect(request).toHaveBeenCalledOnce();
  },
);

it.each(['invalid', link('confirm') + '&newsletter_action=' + link('cancel')])(
  'rejects ambiguous or malformed links locally %#',
  (value) => {
    const ui = show(value);
    expect(ui.getByRole('alert')).toBeInTheDocument();
    expect(location.hash).toBe('#keep=on');
    expect(request).not.toHaveBeenCalled();
  },
);

it('respects the full central cooldown and does not retry indefinitely', async () => {
  request
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '8' } }))
    .mockResolvedValueOnce(Response.json({ ok: true, state: 'ACTIVE' }, { status: 202 }));
  const ui = show(link('confirm'));
  await act(async () => vi.advanceTimersByTimeAsync(7999));
  await act(async () => {
    reconnect();
  });
  expect(request).toHaveBeenCalledOnce();
  await act(async () => vi.advanceTimersByTimeAsync(60000));
  expect(request).toHaveBeenCalledTimes(2);
  expect(ui.getByRole('alert')).toBeInTheDocument();
  expect(location.hash).toContain(link('confirm'));
});

it('ignores a late confirmation after withdrawal, including its recovery timer', async () => {
  let finish;
  request
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(ok('WITHDRAWN'));
  const ui = show(link('confirm'));
  history.replaceState({}, '', '/#newsletter_action=' + link('cancel'));
  await act(async () => {
    window.dispatchEvent(new Event('hashchange'));
  });
  expect(ui.getByRole('status')).toHaveTextContent('You are unsubscribed.');
  await act(async () => {
    finish(ok('ACTIVE'));
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(ui.getByRole('status')).toHaveTextContent('You are unsubscribed.');
  expect(request).toHaveBeenCalledTimes(2);
});

it('does not acknowledge a stale signup over an edited consent or resubmit automatically', async () => {
  let finish;
  request
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(ok());
  const ui = show();
  const input = ui.getByRole('textbox');
  const form = input.form;
  fireEvent.change(input, { target: { value: 'test@example.invalid' } });
  fireEvent.click(ui.getByRole('checkbox'));
  fireEvent.submit(form);
  fireEvent.submit(form);
  fireEvent.click(ui.getByRole('checkbox'));
  await act(async () => {
    finish(ok());
  });
  expect(ui.getByRole('checkbox')).not.toBeChecked();
  expect(ui.queryByRole('status')).toBeNull();
  expect(request).toHaveBeenCalledOnce();
  fireEvent.click(ui.getByRole('checkbox'));
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(ui.getByRole('status')).toHaveTextContent('Check your inbox');
  expect(request).toHaveBeenCalledTimes(2);
});

async function redeem(reply) {
  request.mockResolvedValueOnce(reply);
  const res = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
  await storefront(
    {
      method: 'POST',
      query: { action: 'newsletter-action' },
      headers: {
        host: 'academy.example',
        origin: 'https://academy.example',
        'content-type': 'application/json',
      },
      body: { id, action: 'confirm', token },
    },
    res,
  );
  return res;
}
it('propagates bounded throttling without leaking provider errors', async () => {
  const result = await redeem(
    new Response('provider', { status: 503, headers: { 'Retry-After': '12' } }),
  );
  expect(result.code).toBe(503);
  expect(result.headers['Retry-After']).toBe('12');
  expect(result.body).toEqual({ ok: false });
  const denied = await redeem(new Response('invalid token', { status: 400 }));
  expect(denied.code).toBe(400);
  expect(denied.headers['Retry-After']).toBeUndefined();
  expect(denied.body).toEqual({ ok: false });
  const limited = await redeem(new Response(null, { status: 429 }));
  expect(limited.headers['Retry-After']).toBe('60');
});
it('refuses provisional or contradicted grants and accepts the central POST status', async () => {
  expect((await redeem(Response.json({ state: 'ACTIVE' }, { status: 202 }))).code).toBe(502);
  expect((await redeem(Response.json({ state: 'ACTIVE', accepted: false }))).code).toBe(502);
  expect((await redeem(Response.json({ state: 'ACTIVE' }, { status: 201 }))).body).toEqual({
    ok: true,
    state: 'ACTIVE',
  });
});

it('cancels pending recovery if the link changes without a browser event', async () => {
  request.mockRejectedValueOnce(Error('reply lost'));
  const ui = show(link('confirm'));
  await act(async () => {});
  expect(ui.getByRole('alert')).toBeInTheDocument();
  history.replaceState({}, '', '/account#newsletter_action=' + link('cancel'));
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(request).toHaveBeenCalledOnce();
  expect(location.hash).toContain(link('cancel'));
});

it('preserves a confirmed withdrawal when the browser denies history updates', async () => {
  request.mockResolvedValueOnce(ok('WITHDRAWN'));
  const ui = show(link('cancel'));
  const deny = vi.spyOn(history, 'replaceState').mockImplementationOnce(() => {
    throw Error('blocked');
  });
  try {
    await act(async () => vi.advanceTimersByTimeAsync(10000));
    expect(ui.getByRole('status')).toHaveTextContent('You are unsubscribed.');
    expect(request).toHaveBeenCalledOnce();
  } finally {
    deny.mockRestore();
  }
});

it('does not let a signup response arriving after a confirmed cancellation undo its notice', async () => {
  let cancel, signup;
  request
    .mockReturnValueOnce(
      new Promise((resolve) => {
        cancel = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise((resolve) => {
        signup = resolve;
      }),
    );
  const ui = show(link('cancel'));
  const input = ui.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'fixture@example.invalid' } });
  fireEvent.click(ui.getByRole('checkbox'));
  fireEvent.submit(input.form);
  await act(async () => {
    cancel(ok('WITHDRAWN'));
  });
  await act(async () => {
    signup(ok());
  });
  expect(ui.getByRole('status')).toHaveTextContent('You are unsubscribed.');
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([
  ['direct', 'confirm', 'ACTIVE'],
  ['retry', 'confirm', 'ACTIVE'],
  ['direct', 'cancel', 'WITHDRAWN'],
])('keeps newer consent edits when a %s %s link succeeds', async (mode, action, state) => {
  const pending = Promise.withResolvers();
  if (mode === 'retry') request.mockRejectedValueOnce(Error('lost reply'));
  request.mockReturnValueOnce(pending.promise);
  const ui = show(link(action));
  await act(async () => {});
  const input = ui.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'other@example.invalid' } });
  fireEvent.click(ui.getByRole('checkbox'));
  if (mode === 'retry') await act(async () => vi.advanceTimersByTimeAsync(2500));
  await act(async () => pending.resolve(ok(state)));
  expect(ui.queryByRole('textbox')).toHaveValue('other@example.invalid');
  expect(ui.getByRole('checkbox')).toBeChecked();
  expect(location.hash).toBe('#keep=on');
});
