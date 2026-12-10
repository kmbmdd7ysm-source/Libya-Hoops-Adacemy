import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { cacheConfirmedOrder, readLocalOrders, lookupGuestOrder } from '../src/services/orders';

vi.mock('../src/services/supabase', () => ({
  getSupabase: vi.fn(async () => null),
}));

const read = (file) => readFileSync(file, 'utf8');

describe('LASTWEB final fixes', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the contact consent in the form flow and prevents horizontal page overflow', () => {
    const contact = read('src/pages/ContactPage.jsx');
    const css = read('src/styles/global.css');
    expect(contact).toContain('className="field-check contact-consent"');
    expect(contact).toContain('className="section contact-section"');
    expect(css).toContain('.contact-form .contact-consent');
    expect(css).toMatch(/grid-template-columns:\s*22px minmax\(0, 1fr\)/);
    expect(css).toMatch(/html,[\s\S]*body,[\s\S]*#root[\s\S]*overflow-x:\s*hidden/);
    expect(css).toContain("html[dir='rtl'] .contact-form .contact-consent");
  });

  it('caches only an accepted member receipt and treats central lookup as authoritative', async () => {
    const order = { idempotencyKey: 'test', userId: 'member', email: 'buyer@example.com',
      shipping: { address: 'private' }, customer: { phone: 'private' }, total: 73 };
    cacheConfirmedOrder(order, 'pending');
    cacheConfirmedOrder({ ...order, userId: null }, 'LH-ORD-0000012');
    expect(readLocalOrders().orders).toEqual([]);
    cacheConfirmedOrder(order, 'LH-ORD-0000012');
    expect(readLocalOrders().orders[0]).toMatchObject({ orderNumber: 'LH-ORD-0000012', email: '', customer: {}, shipping: null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    try {
      const lookup = await lookupGuestOrder('LH-ORD-0000012', 'buyer@example.com');
      expect(lookup).toMatchObject({ state: 'not-found', order: null, source: 'center-vision' });
    } finally { vi.unstubAllGlobals(); }
  });
});
