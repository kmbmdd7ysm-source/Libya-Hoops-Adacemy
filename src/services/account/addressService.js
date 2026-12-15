import { customerRequest } from '../customer';
import { getAddressRequirements, normalizeCountryCode } from '../../data/countries';

const clean = (v) =>
  String(v ?? '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
export function normalizeAddress(input) {
  return {
    label: clean(input.label).slice(0, 40) || 'Home',
    first_name: clean(input.firstName).slice(0, 80),
    last_name: clean(input.lastName).slice(0, 80),
    company: clean(input.company).slice(0, 120) || null,
    address_line_1: clean(input.addressLine1).slice(0, 180),
    address_line_2: clean(input.addressLine2).slice(0, 180) || null,
    city: clean(input.city).slice(0, 100),
    region: clean(input.region).slice(0, 100),
    postal_code: clean(input.postalCode).slice(0, 24),
    country: normalizeCountryCode(clean(input.country), ''),
    phone: clean(input.phone).slice(0, 30) || null,
    is_default: Boolean(input.isDefault),
  };
}
export function validateAddress(input) {
  const a = normalizeAddress(input),
    errors = {};
  for (const [k, label] of [
    ['first_name', 'firstName'],
    ['last_name', 'lastName'],
    ['address_line_1', 'addressLine1'],
    ['city', 'city'],
    ['country', 'country'],
  ])
    if (!a[k]) errors[label] = 'required';
  const requirements = getAddressRequirements(a.country);
  if (clean(input.country) && !a.country) errors.country = 'invalid';
  if (requirements?.regionRequired && !a.region) errors.region = 'required';
  if (requirements?.postalCodeRequired && !a.postal_code) errors.postalCode = 'required';
  if (a.country === 'US' && a.postal_code && !/^\d{5}(-\d{4})?$/.test(a.postal_code))
    errors.postalCode = 'invalid';
  if (a.country === 'CA' && a.postal_code && !/^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/i.test(a.postal_code))
    errors.postalCode = 'invalid';
  return { value: a, errors, valid: Object.keys(errors).length === 0 };
}
export async function listAddresses(userId, options = {}) {
  if (!userId) return [];
  const rows = await customerRequest('addresses', { userId, signal: options.signal });
  return addressList(rows);
}
function addressList(rows) {
  if (
    !Array.isArray(rows) ||
    rows.some((row) => !row || typeof row.id !== 'string' || !row.id) ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw new Error('address_service_unavailable');
  return [...rows].sort((a, b) => Number(b.is_default) - Number(a.is_default));
}
export async function saveAddress(userId, input, id, draftId, precondition = {}) {
  if (!userId) throw new Error('sign_in_required');
  const { value, errors, valid } = validateAddress(input);
  if (!valid)
    throw Object.assign(new Error('Invalid address'), { code: 'VALIDATION', fields: errors });
  const target = id || draftId || crypto.randomUUID();
  const saved = await customerRequest('addresses', {
    userId,
    body: { ...precondition, op: 'save', id: target, create: !id, value },
  });
  // The first or only address can become the default automatically at the center.
  if (
    saved?.id !== target ||
    typeof saved.is_default !== 'boolean' ||
    (value.is_default && !saved.is_default) ||
    Object.entries(value).some(([key, field]) => key !== 'is_default' && saved[key] !== field)
  ) {
    throw new Error('address_save_unconfirmed');
  }
  return saved;
}
export async function deleteAddress(userId, id, precondition = {}) {
  if (!userId) throw new Error('sign_in_required');
  if (typeof id !== 'string' || !id.trim()) throw new Error('address_id_required');
  const rows = addressList(
    await customerRequest('addresses', { userId, body: { ...precondition, op: 'delete', id } }),
  );
  if (rows.some((row) => row.id === id)) throw new Error('address_delete_unconfirmed');
  return rows;
}
export async function setDefaultAddress(userId, id, precondition = {}) {
  if (!userId) throw new Error('sign_in_required');
  if (typeof id !== 'string' || !id.trim()) throw new Error('address_id_required');
  const rows = addressList(
    await customerRequest('addresses', { userId, body: { ...precondition, op: 'default', id } }),
  );
  const defaults = rows.filter((row) => row.is_default === true);
  if (defaults.length !== 1 || defaults[0].id !== id)
    throw new Error('address_default_unconfirmed');
  return rows;
}
