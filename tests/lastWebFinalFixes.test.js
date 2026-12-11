import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { getMyOrders, lookupGuestOrder } from '../src/services/orders';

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

  it('keeps guest checkout history private and accepts a central not-found result', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetcher);
    try {
      expect((await getMyOrders(null)).orders).toEqual([]);
      await expect(lookupGuestOrder('LH-ORD-0000012', 'buyer@example.com')).resolves.toMatchObject({
        state: 'not-found',
        order: null,
        source: 'center-vision',
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
