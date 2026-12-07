import { afterEach, describe, expect, it, vi } from 'vitest';
import supportRoute from '../api/formspree.js';
import { prepareSupportForm } from '../server/supportForm.mjs';
import { sendFormspree } from '../src/services/formspree.js';

const contact = {
  form_type: 'contact',
  fullName: 'Fixture Visitor',
  email: 'Fixture@lha.example ',
  inquiryType: 'order',
  language: 'ar',
  message: 'Synthetic support message',
  consent: 'true',
  orderNumber: 'FIXTURE-123',
};
const newsletter = {
  form_type: 'website',
  source: 'newsletter',
  consent: 'true',
  email: 'join@lha.example',
};

function fakeResponse() {
  return {
    statusCode: 0,
    body: null,
    setHeader: vi.fn(),
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Academy support form boundary', () => {
  it('builds distinct server-owned delivery fields for a valid message', () => {
    const prepared = prepareSupportForm(
      { ...contact, _template: 'old', _subject: 'stale', program: 'irrelevant' },
      new Date('2026-12-07T00:00:00Z'),
    );
    expect(prepared.formspree).toMatchObject({
      form_type: 'contact',
      _template: 'table',
      _subject: 'LHA contact: order',
      _replyto: 'fixture@lha.example',
      submittedAt: '2026-12-07T00:00:00.000Z',
      program: '',
      orderNumber: 'FIXTURE-123',
    });
    expect(prepared.centerVision).not.toHaveProperty('_template');
    expect(prepared.centerVision.language).toBe('ar');
  });

  it('leaves the deployed legacy newsletter payload usable only with consent', () => {
    expect(prepareSupportForm(newsletter).formspree).toMatchObject({
      form_type: 'newsletter',
      consent: 'true',
      email: 'join@lha.example',
    });
    expect(prepareSupportForm({ ...newsletter, consent: false })).toBeNull();
  });

  it.each([
    null,
    [],
    { ...contact, email: 'not-an-email' },
    { ...contact, consent: false },
    { ...contact, form_type: 'order' },
  ])('rejects invalid or unrelated payload %o before contacting providers', async (body) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const response = fakeResponse();
    await supportRoute({ method: 'POST', headers: {}, body }, response);
    expect(response.statusCode).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('posts only approved routing data and treats an optional mailbox sync as pending', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ error: 'fixture' }, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const response = fakeResponse();
    await supportRoute({ method: 'POST', headers: {}, body: contact }, response);
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ ok: true, provider: 'formspree', centerVision: 'pending' });
    const form = new URLSearchParams(fetch.mock.calls[0][1].body);
    expect(form.get('_replyto')).toBe('fixture@lha.example');
    expect(JSON.parse(fetch.mock.calls[1][1].body).inquiryType).toBe('order');
  });

  it('rejects an oversized transport before attempting delivery', async () => {
    const response = fakeResponse();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await supportRoute(
      { method: 'POST', headers: { 'content-length': '25000' }, body: contact },
      response,
    );
    expect(response.statusCode).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not expose provider details when mocked provider rejects', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('provider diagnostic fixture', { status: 500 })),
    );
    const response = fakeResponse();
    await supportRoute({ method: 'POST', headers: {}, body: contact }, response);
    expect(response.statusCode).toBe(502);
    expect(response.body).toEqual({ ok: false, error: 'formspree_rejected' });
  });

  it.each([400, 502])(
    'makes only one support attempt after HTTP %s and stores no message',
    async (status) => {
      const fetch = vi.fn(async () => Response.json({ ok: false }, { status }));
      vi.stubGlobal('fetch', fetch);
      const store = vi.spyOn(Storage.prototype, 'setItem');
      try {
        await expect(
          sendFormspree({ formType: 'contact', message: 'Unsaved fixture' }),
        ).rejects.toThrow(`/api/formspree:${status}`);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][0]).toBe('/api/formspree');
        expect(store).not.toHaveBeenCalled();
      } finally {
        store.mockRestore();
      }
    },
  );

  it('requires a valid support API receipt before the form displays success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>unknown status</html>', { status: 200 })),
    );
    await expect(sendFormspree({ formType: 'contact' })).rejects.toThrow(
      'support_delivery_not_confirmed',
    );
  });
});
