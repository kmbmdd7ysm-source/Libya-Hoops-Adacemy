import { expect, it } from 'vitest';
import { authLinkOutcome, isAuthUnavailable, requireAuthAcknowledgement } from '../src/utils/authOutcome';
import { mapError } from '../src/utils/errors';

const user = { id: 'fixture-account', email_confirmed_at: '2026-01-01T00:00:00Z' };
const session = { user };
const accepted = (data) => ({ data, error: null });

it('separates retryable service and transport failures from real auth rejections', () => {
  for (const error of [
    { status: 503, message: 'Upstream response' },
    { status: 0 },
    { name: 'AuthRetryableFetchError' },
    { code: 'request_timeout' },
  ]) {
    expect(isAuthUnavailable(error)).toBe(true);
    expect(mapError(error).code).toBe('auth_network');
  }
  expect(mapError({ status: 400, code: 'invalid_credentials' }).code).toBe('auth_invalid');
  expect(mapError({ status: 400, code: 'email_not_confirmed' }).code).toBe('auth_unverified');
  expect(mapError({ status: 429, message: 'rejected' }).code).toBe('rate_limit');
});

it('requires a structured acknowledgement without assuming reset email delivery', () => {
  for (const result of [null, {}, accepted(null), accepted(false), accepted([]), { data: {} }]) {
    expect(() => requireAuthAcknowledgement('reset', result)).toThrow();
    expect(() => requireAuthAcknowledgement('signup', result)).toThrow();
  }
  expect(requireAuthAcknowledgement('reset', accepted({}))).toEqual({});
  expect(() => requireAuthAcknowledgement('reset', accepted({ failed: true }))).toThrow();
  expect(() => requireAuthAcknowledgement('signup', accepted({}))).toThrow();
  expect(requireAuthAcknowledgement('signup', accepted({ user, session: null })).user).toBe(user);
  expect(requireAuthAcknowledgement('signin', accepted({ user, session })).user).toBe(user);
  expect(() => requireAuthAcknowledgement('signin', accepted({ user, session: null }))).toThrow();
  expect(() => requireAuthAcknowledgement('reset', accepted({}), { local: true })).toThrow();
  expect(() => requireAuthAcknowledgement('resend', accepted({}))).toThrow();
  expect(requireAuthAcknowledgement('resend', accepted({ user: null, session: null }))).toEqual({
    user: null, session: null,
  });
});

it('does not trust link text, URL hints, or empty callback results as proof', () => {
  expect(authLinkOutcome({ handled: false }, { confirmation: true })).toBe('unconfirmed');
  expect(authLinkOutcome({ handled: true, data: {} }, { confirmation: true })).toBe('unconfirmed');
  expect(authLinkOutcome({ handled: true, data: { user } }, { confirmation: true })).toBe('verified');
  expect(authLinkOutcome({ handled: true, error: { status: 503 } }, { confirmation: true })).toBe('unavailable');
  expect(authLinkOutcome({ handled: false }, { recovery: true })).toBe('invalid');
  expect(authLinkOutcome({ handled: true, data: { user, session } }, { recovery: true })).toBe('recovery');
});
