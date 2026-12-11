import { describe, expect, it } from 'vitest';
import { validateAddress } from '../src/services/account/addressService';
import { buildInquiry } from '../api/formspree.js';
describe('account reliability', () => {
  it('accepts a valid US delivery address', () => {
    expect(
      validateAddress({
        firstName: 'Digo',
        lastName: 'Etorki',
        addressLine1: '531 E 5th St',
        city: 'New York',
        region: 'NY',
        postalCode: '10009',
        country: 'US',
      }).valid,
    ).toBe(true);
  });
  it('does not accept a contact inquiry without a valid email', () => {
    expect(buildInquiry({ email: 'invalid', fullName: 'Fixture', message: 'Test' })).toBeNull();
  });
});
