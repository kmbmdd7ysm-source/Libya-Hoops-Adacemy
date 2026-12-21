import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import customer from '../api/customer';
import TrainingPlans from '../src/components/account/TrainingPlans';
import { LanguageProvider } from '../src/context/LanguageContext';
import { STORAGE_KEYS } from '../src/config';
import { SESSION } from '../server/customer-cookie';

const transport = vi.fn();
const token = 'lha_' + 'x'.repeat(43);
const userId = 'verified-account';
const enrollmentPublicId = 'LHA-E-000123';
const endDate = '2099-04-05T11:15:00.000Z';
const renewal = { method: 'cash', revision: 0, enabled: false, sent: false };
const plan = {
  enrollmentPublicId,
  programPublicId: 'LHA-ONLINE-OT9000000000001',
  nameAr: 'تدريب',
  nameEn: 'Training',
  startDate: '2020-01-01T00:00:00.000Z',
  endDate,
  materialAr: 'خطة التدريب',
  materialEn: 'Private material',
  renewal,
};
const choice = {
  enrollmentPublicId,
  enabled: true,
  revision: 0,
  method: 'cash',
  language: 'en',
  endDate,
};
const receipt = { enrollmentPublicId, enabled: true, revision: 1 };
const page = (row = plan) => ({ plans: [row], next: null });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', transport.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});
async function request(body, headers = {}, action = 'renewals') {
  const res = {
    headers: {},
    setHeader(key, value) {
      this.headers[key] = value;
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
      body,
      headers: {
        host: 'shop.test',
        origin: 'https://shop.test',
        'content-type': 'application/json',
        cookie: SESSION + '=' + token,
        'x-lha-customer-id': userId,
        ...headers,
      },
    },
    res,
  );
  return res;
}

it('binds the private page to the signed-in account, strips internal data and projects only authorized materials', async () => {
  expect((await request(undefined, { cookie: '' })).code).toBe(401);
  expect((await request(choice, { 'x-lha-customer-id': '' })).code).toBe(401);
  expect((await request(choice, { origin: 'https://other.test' })).code).toBe(403);
  expect((await request(undefined, { 'x-lha-training-page': 'wrong' })).code).toBe(400);
  expect(transport).not.toHaveBeenCalled();
  transport.mockResolvedValueOnce(
    Response.json(
      page({ ...plan, orderId: 'private', renewal: { ...renewal, recipient: 'private' } }),
    ),
  );
  const result = await request();
  expect(result.data).toEqual(page());
  expect(result.headers['Cache-Control']).toBe('private, no-store');
  expect(transport).toHaveBeenCalledWith(
    expect.stringMatching(/\/v1\/lha\/customer\/data\/renewals$/),
    expect.objectContaining({
      headers: expect.objectContaining({
        authorization: 'Bearer ' + token,
        'x-lha-customer-id': userId,
        'x-lha-training-page': 'first',
      }),
      cache: 'no-store',
    }),
  );
  const external = { ...plan, programPublicId: 'LHA-ONLINE-OT10' };
  transport.mockResolvedValueOnce(Response.json(page(external)));
  const legacy = await request();
  expect(legacy.code).toBe(200);
  expect(legacy.data.plans[0]).not.toHaveProperty('materialEn');
  const withheld = {
    enrollmentPublicId,
    renewal: { ...renewal, method: null, enabled: true, revision: 1 },
  };
  transport.mockResolvedValueOnce(Response.json(page({ ...withheld, materialEn: 'secret' })));
  expect((await request()).data).toEqual(page(withheld));
  transport.mockResolvedValueOnce(Response.json({ plans: [], next: 'LHA-E-000125' }));
  expect((await request(undefined, { 'x-lha-training-page': enrollmentPublicId })).code).toBe(200);
});

it('rejects malformed pages, duplicate or expired grants and replayed cursors', async () => {
  for (const bad of [
    null,
    { plans: Array(51).fill(plan) },
    { plans: [plan, plan], next: null },
    { plans: [], next: 'bad' },
    { plans: [], next: enrollmentPublicId },
    page(null),
    page({ enrollmentPublicId, renewal }),
    page({ ...plan, renewal: null }),
    ...[
      { enrollmentPublicId: '' },
      { programPublicId: 'other' },
      { nameAr: '' },
      { nameEn: 1 },
      { materialEn: '' },
      { materialAr: undefined },
      { endDate: '2001-01-01' },
      { endDate: null },
      { startDate: null },
      { startDate: endDate },
      { programPublicId: 1 },
    ].map((patch) => page({ ...plan, ...patch })),
    ...[
      { revision: -1 },
      { revision: 'a' },
      { enabled: true },
      { enabled: 1 },
      { sent: 'yes' },
      { sent: true },
      { method: 'card' },
      { revision: 1, enabled: true, sent: true },
    ].map((patch) => page({ ...plan, renewal: { ...renewal, ...patch } })),
  ]) {
    transport.mockResolvedValueOnce(Response.json(bad));
    expect((await request(undefined, { 'x-lha-training-page': enrollmentPublicId })).code).toBe(
      502,
    );
  }
  transport.mockResolvedValueOnce(Response.json(page(), { status: 206 }));
  expect((await request()).code).toBe(502);
});

it('requires an exact acknowledgment of the selected enrollment, decision and next revision', async () => {
  transport.mockResolvedValueOnce(Response.json({ ...receipt, owner: 'private' }));
  expect((await request(choice)).data).toEqual(receipt);
  for (const change of [
    { enrollmentPublicId: 'bad' },
    { enrollmentPublicId: 'LHA-E-000111' },
    { enabled: 'yes' },
    { enabled: false },
    { revision: 0 },
  ]) {
    transport.mockResolvedValueOnce(Response.json({ ...receipt, ...change }));
    expect((await request(choice)).code).toBe(502);
  }
  for (const revision of [null, -1]) {
    transport.mockResolvedValueOnce(Response.json(receipt));
    expect((await request({ ...choice, revision })).code).toBe(502);
  }
});

const view = (id = userId) => (
  <LanguageProvider>
    <TrainingPlans userId={id} />
  </LanguageProvider>
);

it('reads past empty pages and sends only explicit consent and cancellation, never card or payment data', async () => {
  transport
    .mockResolvedValueOnce(Response.json({ plans: [], next: 'LHA-E-000100' }))
    .mockResolvedValueOnce(Response.json(page()))
    .mockResolvedValueOnce(Response.json(receipt))
    .mockResolvedValueOnce(Response.json({ ...receipt, enabled: false, revision: 2 }));
  render(view());
  const enable = await screen.findByRole('button', { name: 'Email me a renewal reminder' });
  expect(transport).toHaveBeenCalledTimes(2);
  expect(transport.mock.lastCall[1].headers).toMatchObject({
    'X-LHA-Training-Page': 'LHA-E-000100',
    'X-LHA-Customer-Id': userId,
  });
  expect(screen.getByText(/one-time purchase/i)).toBeVisible();
  fireEvent.click(screen.getByText('View training plan'));
  expect(screen.getByText('Private material')).toBeVisible();
  fireEvent.click(enable);
  const cancel = await screen.findByRole('button', { name: 'Cancel renewal email' });
  expect(JSON.parse(transport.mock.lastCall[1].body)).toEqual(choice);
  fireEvent.click(cancel);
  expect(await screen.findByText(/one-time purchase/i)).toBeVisible();
  expect(JSON.parse(transport.mock.lastCall[1].body)).toEqual({
    enrollmentPublicId,
    enabled: false,
    revision: 1,
  });
});

it('offers Arabic transfer instructions and reloads the authoritative preference after an ambiguous write', async () => {
  localStorage.setItem(STORAGE_KEYS.language, 'ar');
  const transfer = { ...plan, renewal: { ...renewal, method: 'bank_transfer' } };
  transport
    .mockResolvedValueOnce(Response.json(page(transfer)))
    .mockRejectedValueOnce(new Error('lost acknowledgment'))
    .mockResolvedValueOnce(
      Response.json(page({ ...transfer, renewal: { ...transfer.renewal, ...receipt } })),
    );
  render(view());
  fireEvent.click(await screen.findByRole('button', { name: /تعليمات التجديد/ }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByRole('button', { name: 'إلغاء رسالة التجديد' })).toBeVisible();
  expect(JSON.parse(transport.mock.calls[1][1].body)).toEqual({
    ...choice,
    language: 'ar',
    method: 'bank_transfer',
  });
  expect(transport).toHaveBeenCalledTimes(3);
});

it('withholds controls on cards, hides data immediately on account change, and supports retry without exposing the old user', async () => {
  transport
    .mockResolvedValueOnce(Response.json(page({ ...plan, renewal: { ...renewal, method: null } })))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ plans: [], next: null }));
  const { rerender } = render(view());
  await screen.findByText('Private material');
  expect(screen.queryByRole('button')).toBeNull();
  rerender(view('other'));
  expect(screen.queryByText('Private material')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(screen.queryByText('Private material')).toBeNull();
});

it('removes material when a training period expires in an open tab', async () => {
  vi.useFakeTimers();
  transport
    .mockResolvedValueOnce(
      Response.json(page({ ...plan, endDate: new Date(Date.now() + 1000).toISOString() })),
    )
    .mockResolvedValueOnce(Response.json({ plans: [], next: null }));
  await act(async () => {
    render(view());
  });
  expect(screen.getByText('Private material')).toBeInTheDocument();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.queryByText('Private material')).toBeNull();
});

it('rechecks private entitlement on foreground return and ignores stale replies after logout', async () => {
  let release;
  transport.mockResolvedValueOnce(Response.json(page())).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const visible = vi.spyOn(document, 'visibilityState', 'get');
  try {
    const { rerender } = render(view());
    await screen.findByText('Private material');
    visible.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(transport).toHaveBeenCalledTimes(1);
    visible.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Private material')).toBeNull();
    rerender(view(null));
    await act(async () => {
      release(Response.json(page()));
    });
    expect(screen.queryByText('Private material')).toBeNull();
    expect(transport).toHaveBeenCalledTimes(2);
  } finally {
    visible.mockRestore();
  }
});

it('limits file responses to the signed-in enrollment and rejects missing or mismatched grants', async () => {
  const file = { enrollmentPublicId, pdf: btoa('%PDF-1.4\n%%EOF') };
  const read = (headers = {}) =>
    request(undefined, { 'x-lha-training-page': enrollmentPublicId, ...headers }, 'training-file');
  expect((await read({ cookie: '' })).code).toBe(401);
  expect((await read({ 'x-lha-training-page': 'first' })).code).toBe(400);
  expect(transport).not.toHaveBeenCalled();
  for (const wrong of [
    null,
    { ...file, enrollmentPublicId: 'LHA-E-9' },
    { enrollmentPublicId },
    { ...file, pdf: 'invalid' },
    { ...file, pdf: file.pdf + '#' },
    { ...file, pdf: 'a'.repeat(4194305) },
  ]) {
    transport.mockResolvedValueOnce(Response.json(wrong));
    expect((await read()).code).toBe(502);
  }
  transport.mockResolvedValueOnce(Response.json(file, { status: 201 }));
  expect((await read()).code).toBe(502);
  transport.mockResolvedValueOnce(Response.json({ ...file, storageKey: 'private' }));
  const res = await read();
  expect(res.data).toEqual(file);
  expect(res.headers['Cache-Control']).toBe('private, no-store');
  expect(transport.mock.lastCall[1].headers).toMatchObject({
    authorization: 'Bearer ' + token,
    'x-lha-training-page': enrollmentPublicId,
  });
  const external = { ...plan, programPublicId: 'LHA-ONLINE-OT10', fileAvailable: true };
  transport.mockResolvedValueOnce(Response.json(page(external)));
  expect((await request()).data.plans[0]).toMatchObject({ fileAvailable: true });
});

it('requests a private PDF only on click, permits retry, and never downloads after the account unmounts', async () => {
  const external = { ...plan, programPublicId: 'LHA-ONLINE-OT10', fileAvailable: true };
  const file = { enrollmentPublicId, pdf: btoa('%PDF-1.4\n%%EOF') };
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const create = vi.fn(() => 'blob:local');
  const original = URL.createObjectURL;
  URL.createObjectURL = create;
  try {
    transport
      .mockResolvedValueOnce(Response.json(page(external)))
      .mockResolvedValueOnce(Response.json({ ...file, enrollmentPublicId: 'other' }))
      .mockResolvedValueOnce(Response.json(file));
    const { unmount } = render(view());
    const open = await screen.findByRole('button', { name: /Download training plan/ });
    expect(transport).toHaveBeenCalledTimes(1);
    fireEvent.click(open);
    fireEvent.click(await screen.findByText(/File unavailable/));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0].type).toBe('application/pdf');
    expect(transport.mock.lastCall[1].headers['X-LHA-Training-Page']).toBe(enrollmentPublicId);
    let finish;
    transport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(open);
    await waitFor(() => expect(finish).toBeDefined());
    unmount();
    await act(async () => finish(Response.json(file)));
    expect(click).toHaveBeenCalledTimes(1);
  } finally {
    URL.createObjectURL = original;
    click.mockRestore();
  }
});
