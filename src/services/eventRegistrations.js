import {
  eventPublicId,
  isEventRegistrationId,
  isFreeEventReview,
  isOrderNumber,
  validEventPrice,
} from '../utils/eventRegistration.js';

const clean = (value) => (typeof value === 'string' ? value.trim() : '');
export function validateRegistrationInput(input = {}) {
  const name = clean(input.customerName);
  const email = clean(input.email).toLowerCase();
  const phone = clean(input.phone);
  const participantName = clean(input.participantName) || name;
  if (name.length < 2 || name.length > 160) throw new Error('invalid_registration_name');
  if (email.length > 240 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error('invalid_registration_email');
  return { customerName: name, email, phone, participantName };
}
export async function createEventRegistration(eventId, input, options = {}) {
  const registration = validateRegistrationInput(input);
  const id = eventPublicId(eventId);
  if (!id) throw new Error('registration_service_unavailable');
  const response = await fetch('/api/storefront?action=event', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      email: registration.email,
      fullName: registration.customerName,
      accountScope: options.accountScope,
      locale: options.locale,
      phone: registration.phone || undefined,
      notes:
        registration.participantName !== registration.customerName
          ? registration.participantName
          : undefined,
    }),
  });
  if (!response.ok) throw new Error('registration_service_unavailable');
  const result = await response.json();
  if (
    result?.ok !== true ||
    !isEventRegistrationId(result.registrationPublicId) ||
    (Object.hasOwn(result, 'reviewPending') && !isFreeEventReview(result)) ||
    !['CONFIRMED', 'PENDING', 'WAITLISTED'].includes(result.status) ||
    (result.orderPublicId != null && !isOrderNumber(result.orderPublicId)) ||
    (result.status === 'WAITLISTED' && result.orderPublicId != null) ||
    (result.price != null && !validEventPrice(result.price)) ||
    (result.currencyCode != null &&
      (typeof result.currencyCode !== 'string' || !/^[A-Z]{3}$/.test(result.currencyCode))) ||
    (result.status === 'PENDING' &&
      !result.reviewPending &&
      (!isOrderNumber(result.orderPublicId) ||
        result.currencyCode !== 'USD' ||
        result.price == null ||
        Number(result.price) <= 0))
  )
    throw new Error('registration_service_unavailable');
  return {
    registration_id: result.registrationPublicId,
    eventPublicId: id,
    status: result.status,
    ...(result.reviewPending ? { reviewPending: true } : {}),
    trusted_price: result.price,
    currency: result.currencyCode,
  };
}
