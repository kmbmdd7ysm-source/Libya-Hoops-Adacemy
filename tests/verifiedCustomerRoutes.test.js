import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import inquiry from '../api/formspree';
import { retryPendingFormspree } from '../src/services/formspree';
import storefront from '../api/storefront';
import {
  saveAddress,
  validateAddress,
  setDefaultAddress,
  deleteAddress,
} from '../src/services/account/addressService';
import { getOrderDetails } from '../src/services/orders';
import {
  rememberTrackingEmail,
  selectTrackingScope,
  trackingEmail,
} from '../src/services/orderVerification';

const number = 'LH-ORD-0000009';
const address = {
  firstName: 'Test',
  lastName: 'Buyer',
  addressLine1: 'Test St',
  city: 'Tripoli',
  country: 'LY',
};
const email = 'test@example.invalid';
const token = 'f'.repeat(43);
function mockReply(...rows) {
  const fn = vi.fn();
  for (const row of rows)
    fn.mockResolvedValueOnce(row instanceof Response ? row : Response.json(row));
  vi.stubGlobal('fetch', fn);
  return fn;
}
function response() {
  return {
    code: 200,
    setHeader() {},
    status(n) {
      this.code = n;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}
async function action(name, body) {
  const res = response();
  await storefront(
    {
      method: 'POST',
      headers: {
        host: 'academy.example',
        origin: 'https://academy.example',
        'content-type': 'application/json',
      },
      query: { action: name },
      body,
    },
    res,
  );
  return res;
}
beforeEach(() => {
  sessionStorage.clear();
  selectTrackingScope('reset');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('receipts and tracking carried between routes', () => {
  it('drops the last lookup when the account changes and expires the saved email within the same tab', () => {
    vi.useFakeTimers();
    rememberTrackingEmail(null, number, email);
    expect(trackingEmail(null, number)).toBe(email);
    selectTrackingScope('another-account');
    expect(trackingEmail(null, number)).toBe('');
    rememberTrackingEmail('owner', number, email);
    vi.advanceTimersByTime(1800001);
    expect(trackingEmail('owner', number)).toBe('');
  });
  it('keeps tracking usable when the browser cannot write session data', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw Error('disabled');
    });
    rememberTrackingEmail('one', number, email);
    expect(trackingEmail('one', number)).toBe(email);
    expect(trackingEmail('two', number)).toBe('');
  });
  it('reads an owned order after the old purchase email no longer verifies, without saving the other email', async () => {
    const fn = mockReply(new Response(null, { status: 404 }), [{ publicId: number, lines: [] }]);
    const result = await getOrderDetails({ userId: 'owner', orderNumber: number, email });
    expect(result.order.orderNumber).toBe(number);
    expect(result.verifiedEmail).toBeUndefined();
    expect(fn.mock.calls[1][1].headers['X-LHA-Customer-Id']).toBe('owner');
  });
  it('a guest with an unmatched receipt does not request account history', async () => {
    const fn = mockReply(new Response(null, { status: 404 }));
    expect((await getOrderDetails({ orderNumber: number, email })).state).toBe('not-found');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('rejects an unusable destination before saving an address', async () => {
    const fn = mockReply({});
    expect(validateAddress({ ...address, country: 'unused' }).errors.country).toBe('invalid');
    await expect(saveAddress('one', { ...address, country: '' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fn).not.toHaveBeenCalled();
  });
  it('requires the saved address fields, the requested default, and the deleted address to be absent', async () => {
    mockReply(
      { id: 'one', city: 'Other', is_default: true },
      [{ id: 'two', is_default: true }],
      [{ id: 'one', is_default: true }],
    );
    await expect(saveAddress('u', address, 'one')).rejects.toThrow('unconfirmed');
    await expect(setDefaultAddress('u', 'one')).rejects.toThrow('unconfirmed');
    await expect(deleteAddress('u', 'one')).rejects.toThrow('unconfirmed');
  });
  it('requires a canonical inquiry receipt and does not claim a malformed inbox reference was routed', async () => {
    mockReply({ publicId: 'other' }, { publicId: 'INQ-0000016', inboxThreadPublicId: true });
    const req = {
      method: 'POST',
      headers: {},
      body: { inquiryType: 'media', name: 'Team', email, message: 'Test' },
    };
    const first = response(),
      second = response();
    await inquiry(req, first);
    await inquiry(req, second);
    expect(first.code).toBe(502);
    expect(second.body).toMatchObject({ ok: true, inbox: 'pending' });
  });
  it('requires a persisted subscription before acknowledging signup and preserves the public response', async () => {
    mockReply({ accepted: true }, { accepted: true, publicId: 'INQ-0000042' });
    const payload = { email, consent: true };
    expect((await action('newsletter', payload)).code).toBe(502);
    expect((await action('newsletter', payload)).body).toEqual({ ok: true });
  });
  it.each([
    ['confirm', 'WITHDRAWN'],
    ['cancel', 'ACTIVE'],
  ])('checks the returned state against %s', async (kind, wrong) => {
    mockReply({ state: wrong });
    expect(
      (await action('newsletter-action', { id: 'INQ-0000001', action: kind, token })).code,
    ).toBe(502);
  });
});

it('does not turn a saved checkout attempt into a general contact or remove it using an inquiry receipt', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const queuedOrder = { id: 'older-cod', body: { form_type: 'order', syncPayload: {}, email } };
  const contact = {
    id: 'enquiry',
    body: { name: 'Test', email, message: 'Q', inquiryType: 'order' },
  };
  localStorage.setItem('lha-formspree-retry-v3', JSON.stringify([queuedOrder, contact]));
  const fetch = vi.fn(async (_url, options) =>
    Response.json({
      ok: true,
      provider: 'center-vision',
      centerVision: 'synced',
      inquiryPublicId: 'INQ-0000009',
      attemptId: JSON.parse(options.body).attemptId,
    }),
  );
  vi.stubGlobal('fetch', fetch);
  try {
    const results = await Promise.all([retryPendingFormspree(), retryPendingFormspree()]);
    expect(results[0]).toEqual({ sent: 1, remaining: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      ...contact.body,
      attemptId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(JSON.parse(localStorage.getItem('lha-formspree-retry-v3'))).toEqual([queuedOrder]);
    const res = response();
    await inquiry(
      { method: 'POST', headers: {}, body: { ...contact.body, ...queuedOrder.body } },
      res,
    );
    expect(res.code).toBe(400);
  } finally {
    localStorage.removeItem('lha-formspree-retry-v3');
  }
});
