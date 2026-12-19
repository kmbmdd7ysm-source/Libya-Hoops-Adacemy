import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import gateway from '../api/formspree';

const key = 'lha-formspree-retry-v3';
const storage = 'lha-contact-attempt';
const message = { fullName: 'Test User', email: 'fixture@example.invalid', message: 'Hello' };
const row = { id: 'contact', body: message };
const queued = () => JSON.parse(localStorage.getItem(key));
const save = (rows) => localStorage.setItem(key, JSON.stringify(rows));
const confirmation = (body) =>
  Response.json({
    ok: true,
    provider: 'center-vision',
    centerVision: 'synced',
    inquiryPublicId: 'INQ-0000042',
    attemptId: JSON.parse(body).attemptId,
  });
const deliver = vi.fn();
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'fetch',
    deliver.mockReset().mockImplementation(async (_url, init) => confirmation(init.body)),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('preserves a checkout row sharing a legacy identifier and unrelated unreadable rows', async () => {
  const order = { ...row, body: { form_type: 'order', syncPayload: { id: 1 } } };
  save([order, null, row, { unexpected: 'keep' }]);
  const { retryPendingFormspree } = await import('../src/services/formspree');
  await retryPendingFormspree();
  expect(queued()).toEqual([order, null, { unexpected: 'keep' }]);
  expect(deliver).toHaveBeenCalledOnce();
});

it('never removes a replacement or sends a row withdrawn while an earlier receipt was pending', async () => {
  const old = { id: 'other', body: { ...message, message: 'withdrawn' } };
  const replacement = { ...row, body: { ...message, message: 'New details' } };
  save([row, old]);
  deliver.mockImplementationOnce(async (_url, init) => {
    save([replacement]);
    return confirmation(init.body);
  });
  const { retryPendingFormspree } = await import('../src/services/formspree');
  await retryPendingFormspree();
  expect(queued()).toEqual([replacement]);
  expect(deliver).toHaveBeenCalledOnce();
});

it('does not write an empty array when reading the queue fails during acknowledgement', async () => {
  save([row]);
  const extra = { ...row, id: 'later' };
  deliver.mockImplementationOnce(async (_url, init) => {
    save([row, extra]);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
      throw new Error('denied');
    });
    return confirmation(init.body);
  });
  const { retryPendingFormspree } = await import('../src/services/formspree');
  await retryPendingFormspree();
  expect(queued()).toEqual([row, extra]);
});

it.each(['rejection', 'exception', 'getter'])(
  'uses a deterministic legacy key on lock %s',
  async (mode) => {
    save([row]);
    const deny = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal(
      'navigator',
      mode === 'getter'
        ? {
            get locks() {
              return deny();
            },
          }
        : {
            locks: {
              request: mode === 'exception' ? deny : () => Promise.reject(new Error('blocked')),
            },
          },
    );
    const { retryPendingFormspree } = await import('../src/services/formspree');
    const { queuedContactAttempt } = await import('../src/services/contactAttempt');
    await expect(retryPendingFormspree()).resolves.toEqual({ sent: 1, remaining: 0 });
    expect(deliver).toHaveBeenCalledOnce();
    expect(JSON.parse(deliver.mock.calls[0][1].body).attemptId).toBe(
      await queuedContactAttempt(row),
    );
  },
);

it('does not retry an already started lock callback on late browser failure', async () => {
  save([row]);
  vi.stubGlobal('navigator', {
    locks: {
      request: async (_name, work) => {
        await work();
        throw new Error('after start');
      },
    },
  });
  deliver.mockRejectedValueOnce(new Error('ambiguous'));
  const { retryPendingFormspree } = await import('../src/services/formspree');
  await expect(retryPendingFormspree()).rejects.toThrow('after start');
  expect(deliver).toHaveBeenCalledOnce();
  expect(queued()).toEqual([row]);
});

it.each([429, 503])('pauses background replay after %s with a wait hint', async (status) => {
  vi.useFakeTimers();
  save([row, { ...row, id: 'second' }]);
  deliver.mockResolvedValueOnce(new Response(null, { status, headers: { 'Retry-After': '15' } }));
  const { retryPendingFormspree } = await import('../src/services/formspree');
  await expect(retryPendingFormspree()).resolves.toEqual({ sent: 0, remaining: 2 });
  await expect(retryPendingFormspree()).resolves.toEqual({ sent: 0, remaining: 2 });
  expect(deliver).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(15000);
  await expect(retryPendingFormspree()).resolves.toEqual({ sent: 2, remaining: 0 });
});

it('does not include session cookies or the referring URL in a public inquiry', async () => {
  const { sendContactInquiry } = await import('../src/services/formspree');
  await sendContactInquiry(message);
  expect(deliver).toHaveBeenCalledWith(
    '/api/formspree',
    expect.objectContaining({
      credentials: 'omit',
      referrerPolicy: 'strict-origin',
    }),
  );
});

it('recovers multiple interrupted messages across editing, reload, and late completion', async () => {
  const { contactAttempt } = await import('../src/services/contactAttempt');
  const next = { ...message, message: 'Second inquiry' };
  const a = await contactAttempt(message),
    b = await contactAttempt(next);
  expect(a).not.toBe(b);
  expect(sessionStorage.getItem(storage)).not.toMatch(/Hello|Second inquiry|fixture@/);
  vi.resetModules();
  const recovered = await import('../src/services/contactAttempt');
  expect(await recovered.contactAttempt(message)).toBe(a);
  recovered.finishContactAttempt(a);
  expect(await recovered.contactAttempt(next)).toBe(b);
  recovered.finishContactAttempt(b);
  expect(sessionStorage.getItem(storage)).toBeNull();
});

it('reuses an in-memory ID if the secure digest provider rejects', async () => {
  vi.stubGlobal('crypto', {
    subtle: {
      digest: async () => {
        throw Error('denied');
      },
    },
    randomUUID: () => webcrypto.randomUUID(),
  });
  const { contactAttempt } = await import('../src/services/contactAttempt');
  const id = await contactAttempt(message);
  expect(await contactAttempt(message)).toBe(id);
  expect(sessionStorage.getItem(storage)).toBeNull();
});

it('can generate a version 4 UUID with getRandomValues when randomUUID is unavailable', async () => {
  vi.stubGlobal('crypto', {
    subtle: webcrypto.subtle,
    getRandomValues: (a) => webcrypto.getRandomValues(a),
  });
  const { contactAttempt } = await import('../src/services/contactAttempt');
  const id = await contactAttempt(message);
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(await contactAttempt(message)).toBe(id);
});

it.each([429, 503])('forwards normalized backpressure from Center Vision on %s', async (status) => {
  deliver.mockResolvedValueOnce(
    new Response('internal', { status, headers: { 'Retry-After': '15' } }),
  );
  const res = await route(message);
  expect(res.code).toBe(status);
  expect(res.headers.get('Retry-After')).toBe('15');
  expect(res.data).toEqual({ ok: false, error: 'inquiry_delivery_failed' });
});

async function route(body, headers) {
  const res = {
    headers: new Headers(),
    setHeader(k, v) {
      this.headers.set(k, v);
    },
    status(code) {
      this.code = code;
      return this;
    },
    json(value) {
      this.data = value;
    },
  };
  await gateway({ method: 'POST', body, headers }, res);
  return res;
}

it('does not count a truncated inquiry or split Unicode characters as a successful delivery', async () => {
  const receipt = { publicId: 'INQ-0000001' };
  deliver.mockImplementation(async () => Response.json(receipt));
  const full = '🏀'.repeat(5000);
  const complete = await route({ ...message, message: full });
  expect(complete.code).toBe(200);
  expect(JSON.parse(deliver.mock.calls[0][1].body).message).toBe(full);
  expect((await route({ ...message, message: 'a'.repeat(5001) })).code).toBe(400);
  expect((await route({ ...message, fullName: 'Test'.repeat(41) })).code).toBe(400);
  expect(deliver).toHaveBeenCalledOnce();
});

it.each([
  null,
  [],
  { ...message, email: 'invalid' },
  { ...message, inquiryType: 'other' },
  { ...message, message: '' },
  { ...message, form_type: ' ORDER ' },
  { ...message, formType: 'Order' },
  { ...message, source: 'newsletter', consent: false },
])('never relays an invalid inquiry %#', async (body) => {
  expect((await route(body)).code).toBe(400);
  expect(deliver).not.toHaveBeenCalled();
});

it('does not misroute a mixed-case legacy checkout during offline recovery', async () => {
  save([{ ...row, body: { ...message, formType: ' Order ' } }]);
  const { retryPendingFormspree } = await import('../src/services/formspree');
  expect(await retryPendingFormspree()).toEqual({ sent: 0, remaining: 1 });
  expect(deliver).not.toHaveBeenCalled();
});

it('keeps the 32KB limit and JSON requirement on browser inquiries', async () => {
  expect((await route({ ...message, message: 'a'.repeat(32000) })).code).toBe(413);
  expect(
    (await route(message, { origin: 'https://example.invalid', host: 'example.invalid' })).code,
  ).toBe(415);
  expect(deliver).not.toHaveBeenCalled();
});

it('does not confirm a subscription without a central consent receipt', async () => {
  const newsletter = { source: 'newsletter', email: message.email };
  deliver
    .mockResolvedValueOnce(Response.json({ publicId: 'INQ-0000001' }))
    .mockResolvedValueOnce(Response.json({ publicId: 'INQ-0000002', accepted: true }));
  expect((await route({ ...newsletter, consent: 'true' })).code).toBe(502);
  expect((await route({ ...newsletter, consent: true })).code).toBe(200);
});

it('still returns a bounded wait if cancelling an upstream stream fails', async () => {
  deliver.mockResolvedValueOnce({
    status: 429,
    ok: false,
    headers: new Headers(),
    body: { cancel: () => Promise.reject(Error('closed')) },
  });
  const res = await route(message);
  expect(res.headers.get('Retry-After')).toBe('60');
  expect(res.code).toBe(429);
});

it('routes older alternate fields, and only records the relevant category', async () => {
  deliver.mockResolvedValueOnce(Response.json({ publicId: 'INQ-0000001' }));
  const result = await route({
    email: message.email,
    name: 'Customer',
    details: 'Question',
    request_type: 'order',
  });
  expect(result.code).toBe(200);
  expect(JSON.parse(deliver.mock.calls[0][1].body)).toMatchObject({
    inquiryType: 'order',
    message: 'Question',
    metadata: { orderNumber: null },
  });
});

it('retains the first receipt on write denial and recovers the same key after a failed acknowledgement', async () => {
  save([row]);
  const { retryPendingFormspree } = await import('../src/services/formspree');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw Error('denied');
  });
  expect((await retryPendingFormspree()).remaining).toBe(1);
  expect((await retryPendingFormspree()).remaining).toBe(0);
  expect(deliver.mock.calls[0][1].body).toEqual(deliver.mock.calls[1][1].body);
});

it('never replays a stale consent or removes a mismatched request when another receipt succeeds', async () => {
  const newsletter = {
    id: 'news',
    body: { source: 'newsletter', email: message.email, consent: true },
  };
  const other = { id: 'next', body: { ...message, message: 'Another inquiry' } };
  save([row, newsletter, other]);
  deliver.mockResolvedValueOnce(confirmation('{}'));
  const { retryPendingFormspree } = await import('../src/services/formspree');
  expect(await retryPendingFormspree()).toEqual({ sent: 1, remaining: 2 });
  expect(queued()).toEqual([row, newsletter]);
  expect(deliver.mock.calls.map(([, init]) => JSON.parse(init.body).message)).toEqual([
    message.message,
    other.body.message,
  ]);
});

it('ignores non-array queue storage without overwriting it', async () => {
  save({ body: message });
  const { retryPendingFormspree } = await import('../src/services/formspree');
  expect(await retryPendingFormspree()).toEqual({ sent: 0, remaining: 0 });
  expect(queued()).toEqual({ body: message });
});

it('reuses an in-memory opaque attempt when session storage cannot be read or written', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('blocked');
  });
  const { contactAttempt, finishContactAttempt } = await import('../src/services/contactAttempt');
  const a = await contactAttempt(message);
  expect(await contactAttempt(message)).toEqual(a);
  finishContactAttempt(a);
  expect(await contactAttempt(message)).not.toEqual(a);
});

it('does not persist a sensitive payload without an available secure random source', async () => {
  vi.stubGlobal('crypto', { subtle: webcrypto.subtle });
  const { sendContactInquiry } = await import('../src/services/formspree');
  await sendContactInquiry({
    ...message,
    phone: null,
    items: 'ignored',
    shippingAddress: 'ignored',
  });
  expect(sessionStorage.getItem(storage)).toBeNull();
  const sent = JSON.parse(deliver.mock.calls[0][1].body);
  expect(sent).not.toHaveProperty('attemptId');
  expect(sent).not.toHaveProperty('items');
  expect(sent).not.toHaveProperty('shippingAddress');
});

it('drops expired receipts and limits tab recovery to eight unresolved messages', async () => {
  const { contactAttempt } = await import('../src/services/contactAttempt');
  vi.useFakeTimers();
  const id = await contactAttempt(message);
  vi.advanceTimersByTime(30 * 60000);
  expect(await contactAttempt(message)).not.toBe(id);
  for (let n = 0; n < 10; n++) await contactAttempt({ ...message, message: 'Question ' + n });
  const stored = JSON.parse(sessionStorage.getItem(storage));
  expect(stored.pending).toHaveLength(7);
  expect(JSON.stringify(stored)).not.toMatch(/Question|fixture@/);
});

it.each(['program', 'event'])(
  'confirms the same attempt on a %s inquiry without a catalog item',
  async (inquiryType) => {
    const attemptId = webcrypto.randomUUID();
    deliver.mockResolvedValueOnce(
      Response.json({
        attemptId,
        publicId: 'INQ-0000001',
        inboxThreadPublicId: 'COMM-00000001',
      }),
    );
    const res = await route({ ...message, inquiryType, attemptId });
    expect(res.data).toMatchObject({ ok: true, attemptId, inbox: 'routed' });
    expect(JSON.parse(deliver.mock.calls[0][1].body).metadata[inquiryType]).toBeNull();
  },
);

it('masks unclassified upstream failures without inventing a throttle', async () => {
  deliver.mockResolvedValueOnce(new Response('private details', { status: 500 }));
  const res = await route(message);
  expect(res.code).toBe(502);
  expect(res.headers.has('Retry-After')).toBe(false);
  expect(res.data).toEqual({ ok: false, error: 'inquiry_delivery_failed' });
});

it('does not create a replay row for a missing submission or replay an empty queue', async () => {
  const { retryPendingFormspree, sendFormspree } = await import('../src/services/formspree');
  deliver.mockResolvedValueOnce(new Response(null, { status: 400 }));
  await expect(sendFormspree()).rejects.toThrow('/api/formspree:400');
  expect(await retryPendingFormspree()).toEqual({ sent: 0, remaining: 0 });
  expect(queued()).toBeNull();
  expect(deliver).toHaveBeenCalledOnce();
});

it('pauses replay for a minute if a 429 arrives without Retry-After', async () => {
  vi.useFakeTimers();
  save([row]);
  const { retryPendingFormspree } = await import('../src/services/formspree');
  deliver.mockResolvedValueOnce(new Response(null, { status: 429 }));
  await retryPendingFormspree();
  vi.advanceTimersByTime(59999);
  await retryPendingFormspree();
  expect(deliver).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1);
  expect(await retryPendingFormspree()).toEqual({ sent: 1, remaining: 0 });
});

it('distinguishes persistence and inbox routing from external delivery', async () => {
  const record = { publicId: 'INQ-0000011', inboxThreadPublicId: 'COMM-00000011' };
  deliver
    .mockResolvedValueOnce(Response.json(record, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ ...record, accepted: false }))
    .mockResolvedValueOnce(Response.json({ publicId: record.publicId }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(record, { status: 201 }));
  expect((await route(message)).code).toBe(502);
  expect((await route(message)).code).toBe(502);
  expect((await route(message)).data).toMatchObject({
    inquiryPublicId: record.publicId,
    inbox: 'pending',
    delivery: 'unconfirmed',
  });
  expect((await route(message)).data).toMatchObject({
    inquiryPublicId: record.publicId,
    inbox: 'routed',
    delivery: 'unconfirmed',
  });
});

it('retains the same opaque attempt after an accepted but incomplete inquiry', async () => {
  const { sendContactInquiry } = await import('../src/services/formspree');
  deliver.mockImplementationOnce(async (_url, init) =>
    Response.json(await confirmation(init.body).json(), { status: 202 }),
  );
  await expect(sendContactInquiry(message)).rejects.toThrow('receipt_incomplete');
  const id = JSON.parse(sessionStorage.getItem(storage)).id;
  await expect(sendContactInquiry(message)).resolves.toMatchObject({ attemptId: id });
  expect(sessionStorage.getItem(storage)).toBeNull();
});

it.each([
  { inquiryType: 'program', program: 'P'.repeat(121) },
  { inquiryType: 'event', event: 'E'.repeat(121) },
  { inquiryType: 'order', orderNumber: '1'.repeat(81) },
  { country: '\uD83C' },
  { city: 'bad\0value' },
  { phone: '9'.repeat(81) },
  { inquiryType: 'ge\0neral' },
  { subject: '🏀'.repeat(181) },
  { organization: 'O'.repeat(181) },
])('rejects corrupt or overlong inquiry routing fields without truncation %#', async (fields) => {
  expect((await route({ ...message, ...fields })).code).toBe(400);
  expect(deliver).not.toHaveBeenCalled();
});

it('forwards complete Unicode fields and discards stale references from unrelated categories', async () => {
  const subject = '🏀'.repeat(180);
  const city = '🏀'.repeat(120);
  deliver.mockResolvedValueOnce(Response.json({ publicId: 'INQ-0000100' }));
  expect((await route({ ...message, subject, city, program: 'p'.repeat(121) })).code).toBe(200);
  expect(JSON.parse(deliver.mock.calls[0][1].body).metadata).toMatchObject({
    subject,
    city,
    program: null,
  });
});

it('preserves legacy opt-ins without relaying them as ordinary messages on reconnect', async () => {
  const entries = [
    { source: '  Newsletter ' },
    { form_type: 'newsletter' },
    { formType: 'newsletter_subscription' },
    { request_type: 'NEWSLETTER_SUBSCRIPTION' },
    { inquiryType: 'newsletter' },
  ].map((fields, id) => ({ id: 'old' + id, body: { ...message, ...fields, consent: true } }));
  save(entries);
  const { retryPendingFormspree } = await import('../src/services/formspree');
  expect(await retryPendingFormspree()).toEqual({ sent: 0, remaining: entries.length });
  expect(queued()).toEqual(entries);
  expect(deliver).not.toHaveBeenCalled();
});
