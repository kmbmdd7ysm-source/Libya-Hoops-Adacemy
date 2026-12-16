import { afterEach, expect, it, vi } from 'vitest';
import { canRegister, isEventEnded } from '../src/data/events.js';

afterEach(() => vi.useRealTimers());

it('uses Tripoli midnight when registration and event dates cross the year boundary', () => {
  const event = {
    verified: true,
    status: 'open',
    remaining: 1,
    startDate: '2027-01-02',
    registrationDeadline: '2026-12-31',
  };
  const ending = { status: 'closed', endDate: '2026-12-31' };
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-31T21:59:59.999Z'));
  expect(canRegister(event)).toBe(true);
  expect(isEventEnded(ending)).toBe(false);
  vi.setSystemTime(new Date('2026-12-31T22:00:00.000Z'));
  expect(canRegister(event)).toBe(false);
  expect(isEventEnded(ending)).toBe(true);
});
