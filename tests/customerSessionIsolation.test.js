import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import customer from '../api/customer';
import { customerRequest } from '../src/services/customer';
import { ACTION, SESSION } from '../server/customer-cookie';

const transport = vi.fn();
const token = 'lha_' + 'z'.repeat(43);
const proof = 'r'.repeat(43);
const active = SESSION + '=' + token;
const recovering = active + '; ' + ACTION + '=' + proof;
const user = { id: 'buyer', email: 'buyer@example.test' };
const issued = { user, token, expiresAt: '2099-01-01T00:00:00Z' };
const defer = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

beforeEach(() => {
  vi.stubGlobal('fetch', transport.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function send(action, body, cookie = active, headers = {}) {
  const response = {
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(data) {
      this.data = data;
    },
  };
  await customer(
    {
      method: body === undefined ? 'GET' : 'POST',
      query: { action },
      headers: {
        host: 'shop.test',
        origin: 'https://shop.test',
        'content-type': 'application/json',
        cookie,
        ...headers,
      },
      body,
    },
    response,
  );
  return response;
}

it.each([
  ['profile'],
  ['addresses'],
  ['orders'],
  ['state'],
  ['password', {}],
  ['change-email', {}],
  ['delete-account', {}],
])('blocks %s from a previous session while password recovery is pending', async (action, body) => {
  transport.mockResolvedValue(Response.json({}));
  const result = await send(action, body, recovering);
  expect(result.code).toBe(401);
  expect(transport).not.toHaveBeenCalled();
});
it('keeps a pending recovery proof after a different expired link', async () => {
  transport.mockResolvedValue(new Response(null, { status: 400 }));
  const result = await send('redeem', { token: 'w'.repeat(43) }, recovering);
  expect(result.headers['Set-Cookie']).toBeUndefined();
  expect(result.code).toBe(400);
});
it('retains the recovery proof on a rejected UTF-8 password and permits correction', async () => {
  transport.mockResolvedValueOnce(Response.json({ requiresPassword: true }));
  const { recoveryId } = (await send('redeem', { token: proof })).data;
  transport.mockClear().mockResolvedValueOnce(Response.json(issued));
  const failed = await send('redeem', { password: 'ش'.repeat(37), recoveryId }, recovering);
  expect(failed.code).toBe(400);
  expect(failed.headers['Set-Cookie']).toBeUndefined();
  expect(transport).not.toHaveBeenCalled();
  const next = await send('redeem', { password: 'ش'.repeat(36), recoveryId }, recovering);
  expect(next.code).toBe(200);
  expect(JSON.parse(transport.mock.lastCall[1].body).token).toBe(proof);
  expect(next.headers['Set-Cookie'][1]).toContain('Max-Age=0');
});
it('rejects an interrupted reset after another link replaces the cookie and preserves the newer form', async () => {
  const second = 'v'.repeat(43);
  const latest = active + '; ' + ACTION + '=' + second;
  const password = 'fixture-password';
  transport.mockImplementation(async () => Response.json({ requiresPassword: true }));
  const old = (await send('redeem', { token: proof })).data;
  const current = (await send('redeem', { token: second }, recovering)).data;
  expect(old.recoveryId).not.toBe(current.recoveryId);
  transport.mockClear();
  for (const [body, cookie] of [
    [{ password, recoveryId: old.recoveryId }, latest],
    [{ password, recoveryId: old.recoveryId }, active],
    [{ password }, latest],
    [{ password, token: proof, recoveryId: current.recoveryId }, latest],
  ]) {
    const stale = await send('redeem', body, cookie);
    expect(stale.code).toBe(409);
    expect(stale.headers['Set-Cookie']).toBeUndefined();
  }
  expect(transport).not.toHaveBeenCalled();
  const valid = { password, recoveryId: current.recoveryId };
  const unconfirmed = await send('redeem', valid, latest);
  expect(unconfirmed.code).toBe(502);
  expect(unconfirmed.headers['Set-Cookie']).toBeUndefined();
  transport.mockResolvedValueOnce(Response.json(issued));
  const success = await send('redeem', valid, latest);
  expect(success.code).toBe(200);
  expect(JSON.parse(transport.mock.lastCall[1].body)).toEqual({ token: second, password });
});
it('cancels a pending reset without an old login or any remote request', async () => {
  const result = await send('logout', {}, ACTION + '=' + proof);
  expect(result.code).toBe(200);
  expect(result.headers['Set-Cookie']).toContainEqual(expect.stringContaining(ACTION + '=;'));
  expect(result.headers['Set-Cookie'].every((cookie) => cookie.includes('Max-Age=0'))).toBe(true);
  expect(transport).not.toHaveBeenCalled();
});
it.each([
  ['login', {}, issued],
  ['register', {}, { accepted: true }],
  ['recover', {}, { accepted: true }],
  ['redeem', { token: proof }, issued],
  ['status', undefined, { available: true, authority: 'center-vision' }],
])('sends no prior session token to %s', async (action, body, response) => {
  transport.mockResolvedValue(Response.json(response));
  expect((await send(action, body)).code).toBe(200);
  expect(transport.mock.lastCall[1].headers.authorization).toBeUndefined();
});
it('acknowledges an already cleared logout locally without forwarding an empty session', async () => {
  const result = await send('logout', {}, '');
  expect(result.code).toBe(200);
  expect(result.data).toEqual({});
  expect(transport).not.toHaveBeenCalled();
});
it('still permits logout when a recovery proof is active', async () => {
  transport.mockResolvedValue(new Response(null, { status: 204 }));
  const result = await send('logout', {}, recovering);
  expect(result.headers['Set-Cookie']).toHaveLength(3);
  expect(transport.mock.lastCall[1].headers.authorization).toBe('Bearer ' + token);
});
it.each(['session', 'profile', 'login'])(
  'limits %s profile data to the storefront contract',
  async (action) => {
    const profile = {
      display_name: 'Fixture',
      preferred_categories: ['training'],
      marketing_consent: false,
      preferred_currency: 'LYD',
      avatar_url: null,
    };
    const privateProfile = { ...profile, passwordHash: 'private', internal: { token } };
    const account = { ...user, profile: privateProfile };
    transport.mockResolvedValue(
      Response.json(
        action === 'session'
          ? account
          : action === 'login'
            ? { ...issued, user: account }
            : privateProfile,
      ),
    );
    const result = await send(action, action === 'login' ? {} : undefined);
    expect(result.data).toEqual(action === 'profile' ? profile : { user: { ...user, profile } });
  },
);
it.each([
  ['profile', { preferred_colors: 'blue' }],
  ['profile', { display_name: { token } }],
  ['profile', { marketing_consent: 'false' }],
  ['session', { ...user, profile: { preferred_categories: [{ token }] } }],
  ['state', { version: -1 }],
  ['state', { version: 4, cart: {} }],
  ['addresses', [{}]],
  ['status', { available: true, authority: 'foreign' }],
])('rejects malformed %s acknowledgements', async (action, response) => {
  transport.mockResolvedValue(Response.json(response));
  const result = await send(action);
  expect(result.code).toBe(502);
  expect(result.headers['Set-Cookie']).toBeUndefined();
});
it('rejects an unrelated identity before setting a new cookie', async () => {
  transport.mockResolvedValue(Response.json(issued));
  expect(
    (await send('login', { email: 'unrelated@example.test' })).headers['Set-Cookie'],
  ).toBeUndefined();
  transport.mockResolvedValue(Response.json(issued));
  expect(
    (await send('password', {}, active, { 'x-lha-customer-id': 'another' })).headers['Set-Cookie'],
  ).toBeUndefined();
});
it('emits only the active state and confirmed revision, stripping unrelated account fields', async () => {
  const state = { cart: [], compare: [], wishlist: [], recentlyViewed: [], version: 3 };
  transport.mockResolvedValueOnce(Response.json({ ...state, token }));
  expect((await send('state')).data).toEqual(state);
  transport.mockResolvedValueOnce(Response.json({ ...state, token }));
  expect((await send('state', state)).data).toEqual({ version: 3 });
});
it('keeps empty initial state and rejects a write acknowledged for another revision', async () => {
  transport.mockResolvedValueOnce(Response.json({ version: 0 }));
  expect((await send('state')).data).toEqual({ version: 0 });
  transport.mockResolvedValueOnce(Response.json({ version: 2 }));
  expect((await send('state', { version: 1 })).code).toBe(502);
});
it('keeps address receipts free of unrelated account metadata', async () => {
  const row = {
    id: 'a',
    first_name: 'Fixture',
    is_default: true,
    updated_at: '2026-01-01',
    address_line_1: 'Example',
  };
  transport.mockResolvedValueOnce(Response.json([{ ...row, token }]));
  expect((await send('addresses')).data).toEqual([row]);
  transport.mockResolvedValueOnce(Response.json({ ...row, token }));
  expect((await send('addresses', { op: 'save', id: row.id })).data).toEqual(row);
});

it('does not deliver stale private data after the reader aborts during response decoding', async () => {
  const controller = new AbortController();
  transport.mockResolvedValue({
    ok: true,
    json: async () => {
      controller.abort();
      return { private: true };
    },
  });
  await expect(
    customerRequest('profile', { userId: 'a', signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
});
it('does not send an already aborted customer write', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    customerRequest('profile', { userId: 'a', body: {}, signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(transport).not.toHaveBeenCalled();
});
it.each(['logout', 'logout-all'])(
  'binds %s to the newest confirmed account after a stale session response',
  async (action) => {
    const stale = defer();
    transport
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(Response.json({ user }))
      .mockResolvedValueOnce(Response.json({}));
    const read = customerRequest('session');
    await customerRequest('login', { body: {} });
    stale.resolve(Response.json({ user: { id: 'former' } }));
    await read;
    await customerRequest(action, { body: {} });
    expect(transport.mock.lastCall[1].headers['X-LHA-Customer-Id']).toBe('buyer');
  },
);
it('lets concurrent session checks share a lock and waits for them before a cookie-changing login', async () => {
  const request = vi.fn((_key, _options, fn) => fn());
  vi.stubGlobal('navigator', { locks: { request } });
  transport
    .mockResolvedValueOnce(Response.json({ user }))
    .mockResolvedValueOnce(Response.json({ user }));
  await customerRequest('session');
  await customerRequest('login', { body: {} });
  expect(request.mock.calls.map(([key, opt]) => [key, opt.mode])).toEqual([
    ['lha-customer-session', 'shared'],
    ['lha-customer-session', 'exclusive'],
  ]);
});
it('falls back once if the browser denies a session lock and never repeats a failed write', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Denied', 'SecurityError'))
    .mockImplementationOnce((_key, _options, fn) => fn());
  vi.stubGlobal('navigator', { locks: { request } });
  transport
    .mockResolvedValueOnce(Response.json({ user }))
    .mockRejectedValueOnce(new Error('offline'));
  await customerRequest('session');
  await expect(customerRequest('login', { body: {} })).rejects.toThrow('offline');
  expect(transport).toHaveBeenCalledTimes(2);
});

it('keeps HTTP auth outcome even when upstream cancellation fails', async () => {
  const cancel = vi.fn().mockRejectedValue(new Error('broken stream'));
  transport.mockResolvedValue({ ok: false, status: 401, body: { cancel } });
  expect((await send('orders')).code).toBe(401);
  expect(cancel).toHaveBeenCalledOnce();
});
it('keeps checkout return in the dedicated header on registration', async () => {
  transport.mockResolvedValueOnce(Response.json({ accepted: true }));
  expect((await send('register', { email: user.email, returnTo: '/checkout' })).code).toBe(200);
  expect(transport.mock.lastCall[1].headers['x-lha-checkout-return']).toBe('1');
  expect(JSON.parse(transport.mock.lastCall[1].body)).toEqual({ email: user.email });
});
it.each([
  '/checkout',
  'https://foreign.invalid/checkout',
  '//invalid.test/path',
  '/checkout?url=other',
])('keeps only an exact checkout return for password recovery (%s)', async (returnTo) => {
  transport.mockResolvedValueOnce(Response.json({ accepted: true }));
  expect((await send('recover', { email: user.email, returnTo })).code).toBe(200);
  const options = transport.mock.lastCall[1];
  expect(options.headers['x-lha-checkout-return']).toBe(returnTo === '/checkout' ? '1' : undefined);
  expect(JSON.parse(options.body)).toEqual({ email: user.email });
});
it('distinguishes a recent session requirement from invalid login credentials', async () => {
  transport.mockImplementation(async () => new Response(null, { status: 401 }));
  expect((await send('password', {})).data.error).toBe('Expired session');
  expect((await send('login', {})).data.error).toBe('Invalid credentials');
});
it('does not accept an arbitrary 200 as logout or clear a live session', async () => {
  transport.mockResolvedValueOnce(Response.json({}));
  const result = await send('logout', {});
  expect(result.code).toBe(502);
  expect(result.headers['Set-Cookie']).toBeUndefined();
});
it('validates preference versions and scoped shopping receipts', async () => {
  const marketing_version = 'b'.repeat(64);
  const profile = { marketing_version, marketing_consent: false };
  transport.mockResolvedValueOnce(Response.json(profile));
  expect((await send('profile')).data).toEqual(profile);
  transport.mockResolvedValueOnce(Response.json({ marketing_consent: false }));
  expect((await send('profile', profile)).code).toBe(502);
  transport.mockResolvedValueOnce(Response.json({ ...profile, marketing_consent: true }));
  expect((await send('profile', profile)).code).toBe(502);
  transport.mockResolvedValueOnce(Response.json(profile));
  expect((await send('profile', profile)).data).toEqual(profile);
  transport.mockResolvedValueOnce(Response.json({ ...profile, marketing_version: 'invalid' }));
  expect((await send('profile')).code).toBe(502);
  const state = {
    version: 0,
    purchaseReceipts: ['LH-ORD-1000001'],
    cartEditReceipts: [crypto.randomUUID()],
  };
  for (const cartEditReceipts of [{}, ['bad data'], [22], Array(129).fill('id'), ['a', 'a']]) {
    transport.mockResolvedValueOnce(Response.json({ ...state, cartEditReceipts }));
    expect((await send('state')).code).toBe(502);
  }
  transport.mockResolvedValueOnce(Response.json(state));
  expect((await send('state')).data).toEqual(state);
  for (const purchaseReceipts of [
    {},
    ['bad'],
    [...state.purchaseReceipts, ...state.purchaseReceipts],
  ]) {
    transport.mockResolvedValueOnce(Response.json({ ...state, purchaseReceipts }));
    expect((await send('state')).code).toBe(502);
  }
});
it('rejects malformed address snapshots', async () => {
  transport.mockResolvedValueOnce(Response.json({}));
  expect((await send('addresses')).code).toBe(502);
});
it('rejects data from a private account after a completed login switch', async () => {
  const gate = defer();
  transport
    .mockResolvedValueOnce(Response.json({ user }))
    .mockReturnValueOnce(gate.promise)
    .mockResolvedValueOnce(Response.json({ user: { id: 'other' } }));
  await customerRequest('session');
  const read = customerRequest('profile', { userId: user.id });
  await customerRequest('login', { body: {} });
  gate.resolve(Response.json({ display_name: 'old' }));
  await expect(read).rejects.toMatchObject({ status: 409 });
});

function legacyAbortController() {
  class LegacyController extends AbortController {
    constructor() {
      super();
      Object.defineProperty(this.signal, 'throwIfAborted', { value: undefined });
    }
  }
  vi.stubGlobal('AbortController', LegacyController);
}

it('loads a valid session in WebViews without AbortSignal.throwIfAborted', async () => {
  legacyAbortController();
  transport.mockResolvedValueOnce(Response.json({ user }));
  await expect(customerRequest('session')).resolves.toEqual({ user });
  expect(transport).toHaveBeenCalledOnce();
});

it('still rejects an expired account response without AbortSignal.throwIfAborted', async () => {
  legacyAbortController();
  vi.useFakeTimers();
  const gate = defer();
  transport.mockResolvedValueOnce({ ok: true, json: () => gate.promise });
  const read = customerRequest('profile', { userId: user.id });
  vi.advanceTimersByTime(18000);
  gate.resolve({ first_name: 'Old' });
  await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  expect(transport).toHaveBeenCalledOnce();
});

it('returns only current private training material and binds the request to the active account', async () => {
  const fields = {
    enrollmentPublicId: 'LHA-E-000123',
    programPublicId: 'LHA-ONLINE-OT9000000000001',
    nameEn: 'Test',
    nameAr: 'تدريب',
    materialEn: 'Sample plan',
    materialAr: 'خطة تجريبية',
    startDate: '2020-01-01T00:00:00Z',
    endDate: '2099-01-01T00:00:00Z',
  };
  transport.mockResolvedValueOnce(
    Response.json([{ ...fields, personId: 'internal', reference: 'private' }]),
  );
  const response = await send('training', undefined, active, { 'x-lha-customer-id': user.id });
  expect(response.code).toBe(200);
  expect(response.data).toEqual([fields]);
  expect(response.headers['Cache-Control']).toBe('private, no-store');
  expect(transport).toHaveBeenCalledWith(
    expect.stringMatching(/\/v1\/lha\/customer\/data\/training$/),
    expect.objectContaining({
      cache: 'no-store',
      headers: expect.objectContaining({
        'x-lha-customer-id': user.id,
        authorization: 'Bearer ' + token,
      }),
    }),
  );
  expect((await send('training', undefined, recovering)).code).toBe(401);
  expect((await send('training', {})).code).toBe(405);
  for (const body of [
    {},
    Array(51).fill(fields),
    [null],
    [fields, fields],
    ...[
      { nameEn: '' },
      { nameAr: null },
      { programPublicId: 'other' },
      { enrollmentPublicId: 'invalid' },
      { startDate: '2100-01-01T00:00:00Z' },
      { endDate: '2019-01-01T00:00:00Z' },
      { materialEn: 'a'.repeat(8001) },
      { materialAr: undefined },
    ].map((change) => [{ ...fields, ...change }]),
  ]) {
    transport.mockResolvedValueOnce(Response.json(body));
    expect((await send('training')).code).toBe(502);
  }
  transport.mockResolvedValueOnce(Response.json([]));
  expect((await send('training')).data).toEqual([]);
});

it('follows a private training cursor even when a scanned page has no usable material', async () => {
  const next = 'LHA-E-000500';
  const read = (page) =>
    send('training', undefined, active, {
      'x-lha-customer-id': user.id,
      'x-lha-training-page': page,
    });
  for (const page of ['LH-ORD-0012345', ['first'], '']) expect((await read(page)).code).toBe(400);
  transport.mockResolvedValueOnce(Response.json({ plans: [], next }));
  const first = await read('first');
  expect(first.data).toEqual([]);
  expect(first.headers['X-LHA-Training-Next']).toBe(next);
  transport.mockResolvedValueOnce(Response.json({ plans: [], next: null }));
  expect((await read(next)).headers['X-LHA-Training-Next']).toBeUndefined();
  expect(transport.mock.calls.at(-1)[1].headers['x-lha-training-page']).toBe(next);
  for (const reply of [
    [],
    { plans: [], next },
    { plans: [], next: 1 },
    { plans: [], next: 'unknown' },
    null,
  ]) {
    transport.mockResolvedValueOnce(Response.json(reply));
    expect((await read(next)).code).toBe(502);
  }
});

it('accepts only exact replay evidence for previously submitted state receipts', async () => {
  const body = {
    version: 4,
    cartEditReceipts: ['old', 'new'],
    purchaseReceipts: ['LH-ORD-1200000'],
  };
  const replayed = { cartEditReceipts: ['old'], purchaseReceipts: [] };
  transport.mockResolvedValueOnce(Response.json({ version: 3, replayed, privateField: 'denied' }));
  expect((await send('state', body, active)).data).toEqual({ version: 3, replayed });
  for (const result of [
    { version: 4, replayed },
    { version: 2, replayed },
    { version: 3, replayed: null },
    { version: 3, replayed: { cartEditReceipts: [], purchaseReceipts: [] } },
    { version: 3, replayed: { cartEditReceipts: ['unknown'], purchaseReceipts: [] } },
    { version: 3, replayed: { cartEditReceipts: ['old', 'old'], purchaseReceipts: [] } },
    { version: 3, replayed: { cartEditReceipts: ['old'], purchaseReceipts: ['bad'] } },
    { version: 3, replayed: { cartEditReceipts: ['bad entry'], purchaseReceipts: [] } },
    { version: 3, replayed: { cartEditReceipts: ['old'] } },
  ]) {
    transport.mockResolvedValueOnce(Response.json(result));
    expect((await send('state', body, active)).code).toBe(502);
  }
});
