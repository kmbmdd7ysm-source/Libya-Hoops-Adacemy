import { expect, it } from 'vitest';
import { translations } from '../src/data/translations';
import { checkoutEmailMatches, checkoutErrors } from '../src/utils/checkoutValidation';

const user = { email: 'athlete@example.test' };
const form = {
  email: '  Athlete@example.TEST ',
  phone: '0910000000',
  firstName: 'Demo',
  lastName: 'Player',
  address: 'Training hall',
  city: 'Tripoli',
  state: '',
  postal: '',
};
const draft = {
  form,
  user,
  country: 'LY',
  needsAddress: true,
  paymentMethod: 'cash',
  cashBag: true,
  currency: 'USD',
  rateReady: true,
  hasPhysical: true,
  shippingQuoteRequired: false,
  agree: true,
};
for (const lang of ['ar', 'en']) {
  const language = { lang, t: translations[lang], pick: (v) => v[lang] };
  const errors = (change = {}) => checkoutErrors({ ...draft, ...change }, language);
  it('requires a reachable delivery number for physical and mixed bags only in ' + lang, () => {
    for (const phone of [
      '',
      undefined,
      12345678,
      '123456',
      '++1234567',
      '1234567x',
      '1'.repeat(16),
      ' '.repeat(30) + '1234567',
    ]) {
      expect(errors({ form: { ...form, phone } })).toEqual({ phone: expect.any(String) });
    }
    for (const phone of ['+218 91 000 0000', '(091) 000-0000', '٠٩١٠٠٠٠٠٠٠', '۰۹۱۰۰۰۰۰۰۰']) {
      expect(errors({ form: { ...form, phone } })).toEqual({});
    }
    expect(errors({ hasPhysical: false, form: { ...form, phone: '' } })).toEqual({});
  });
  it('checks the restored destination, cash grant and buyer together in ' + lang, () => {
    expect(errors()).toEqual({});
    expect(errors({ country: 'ZZ' })).toMatchObject({
      country: expect.any(String),
      payment: expect.any(String),
    });
    expect(errors({ country: 'US' })).toMatchObject({
      state: language.t.checkout.requiredError,
      postal: language.t.checkout.requiredError,
      payment: expect.any(String),
    });
    expect(errors({ cashBag: false })).toEqual({ payment: expect.any(String) });
    expect(errors({ user: { email: 'another@example.test' }, agree: false })).toEqual({
      email: language.t.checkout.emailError,
      agree: language.t.checkout.termsError,
    });
    expect(errors({ form: { ...form, firstName: ' ' } })).toEqual({
      firstName: language.t.checkout.requiredError,
    });
  });
  it(
    'keeps missing rates distinct from missing quotes for physical and digital orders in ' + lang,
    () => {
      const live = errors({ rateReady: false });
      expect(live).toEqual({ shipping: expect.stringContaining(lang === 'en' ? 'rate' : 'الصرف') });
      const digital = {
        hasPhysical: false,
        needsAddress: false,
        paymentMethod: 'online',
        country: 'US',
        rateReady: false,
      };
      expect(errors(digital)).toEqual({});
      expect(errors({ ...digital, currency: 'LYD' })).toEqual(live);
      const unquoted = errors({ shippingQuoteRequired: true });
      expect(unquoted.shipping).toBeTruthy();
      expect(unquoted).not.toEqual(live);
      expect(errors({ rateReady: false, shippingQuoteRequired: true })).toEqual(unquoted);
    },
  );
}
it('never treats missing draft or owner identity as a verified match', () => {
  expect(checkoutEmailMatches(undefined, user)).toBe(false);
  expect(checkoutEmailMatches(user.email, {})).toBe(false);
  expect(checkoutEmailMatches('invalid', null)).toBe(false);
  expect(checkoutEmailMatches(form.email, null)).toBe(true);
});
it('does not coerce malformed restored addresses or owner fields into an accepted draft', () => {
  const language = { lang: 'en', t: translations.en, pick: (v) => v.en };
  const e = checkoutErrors(
    {
      ...draft,
      country: 'US',
      user: { email: 42 },
      form: { ...form, firstName: null, address: ['first'], state: 42, postal: 0 },
    },
    language,
  );
  expect(e.email).toBe(language.t.checkout.emailError);
  for (const key of ['firstName', 'address', 'state', 'postal'])
    expect(e[key]).toBe(language.t.checkout.requiredError);
  expect(e.payment).toBeTruthy();
});
