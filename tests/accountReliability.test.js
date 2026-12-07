import { describe, expect, it } from 'vitest';
import { validateAddress } from '../src/services/account/addressService';
import { readFileSync } from 'node:fs';
describe('account reliability', () => {
  it('accepts a valid US delivery address', () => {
    expect(
      validateAddress({
        firstName: 'Fixture',
        lastName: 'Visitor',
        addressLine1: '123 Fixture Avenue',
        city: 'New York',
        region: 'NY',
        postalCode: '10001',
        country: 'US',
      }).valid,
    ).toBe(true);
  });
  it('uses the production order notification endpoint', () => {
    expect(readFileSync('api/order-notification.js', 'utf8')).toContain('FORMSPREE_ORDER_ENDPOINT');
  });
});
