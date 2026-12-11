
const clean = (value) => String(value || '').trim();
export function validateRegistrationInput(input = {}) {
  const name = clean(input.customerName);
  const email = clean(input.email).toLowerCase();
  const phone = clean(input.phone);
  const participantName = clean(input.participantName) || name;
  if (name.length < 2) throw new Error('invalid_registration_name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('invalid_registration_email');
  return { customerName: name, email, phone, participantName };
}
export async function createEventRegistration(eventId, input) {
  const registration = validateRegistrationInput(input);
  const response = await fetch('/api/storefront?action=event',{ method:'POST',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({id:/^ev[0-9]{2,6}$/i.test(eventId) ? 'LHA-EVENT-'+eventId.toUpperCase() : eventId,email:registration.email,fullName:registration.customerName,
      phone:registration.phone || undefined,notes:registration.participantName !== registration.customerName ? registration.participantName : undefined}) });
  if (!response.ok) throw new Error('registration_service_unavailable');
  const result = await response.json();
  if (result?.ok !== true || typeof result.registrationPublicId !== 'string' ||
      !/^LHA-EVR-\d{7,}$/.test(result.registrationPublicId) ||
      !['CONFIRMED','PENDING','WAITLISTED'].includes(result.status) ||
      (result.status === 'PENDING' && (result.currencyCode !== 'USD' ||
       !['string','number'].includes(typeof result.price) ||
       !Number.isFinite(Number(result.price)) || Number(result.price) <= 0))) throw new Error('registration_service_unavailable');
  return { registration_id:result.registrationPublicId, status:result.status, trusted_price:result.price, currency:result.currencyCode };
}
