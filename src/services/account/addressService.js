import { getSupabase } from '../supabase';
import { getAddressRequirements, normalizeCountryCode } from '../../data/countries';

const clean = (v) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
const localKey = (userId) => `lha-addresses-v2:${userId}`;
const readLocal = (userId) => {
  try { return JSON.parse(localStorage.getItem(localKey(userId)) || '[]'); } catch { return []; }
};
const writeLocal = (userId, rows) => localStorage.setItem(localKey(userId), JSON.stringify(rows));
const now = () => new Date().toISOString();
const normalizeRow = (row = {}) => row.line1 === undefined && row.line2 === undefined ? row : ({
  ...row,
  address_line_1: row.address_line_1 || row.line1 || '',
  address_line_2: row.address_line_2 || row.line2 || null,
});
const cloudPayload = (value, userId) => ({
  user_id: userId, label: value.label, first_name: value.first_name, last_name: value.last_name,
  company: value.company, line1: value.address_line_1, line2: value.address_line_2, city: value.city,
  region: value.region, postal_code: value.postal_code, country: value.country, phone: value.phone,
  is_default: value.is_default, updated_at: now(),
});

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
    country: normalizeCountryCode(clean(input.country)),
    phone: clean(input.phone).slice(0, 30) || null,
    is_default: Boolean(input.isDefault),
  };
}
export function validateAddress(input) {
  const a = normalizeAddress(input), errors = {};
  for (const [k, label] of [['first_name','firstName'],['last_name','lastName'],['address_line_1','addressLine1'],['city','city'],['country','country']]) if (!a[k]) errors[label] = 'required';
  const requirements = getAddressRequirements(a.country);
  if (!requirements) errors.country = 'invalid';
  if (requirements?.regionRequired && !a.region) errors.region = 'required';
  if (requirements?.postalCodeRequired && !a.postal_code) errors.postalCode = 'required';
  if (a.country === 'US' && a.postal_code && !/^\d{5}(-\d{4})?$/.test(a.postal_code)) errors.postalCode = 'invalid';
  if (a.country === 'CA' && a.postal_code && !/^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/i.test(a.postal_code)) errors.postalCode = 'invalid';
  return { value: a, errors, valid: Object.keys(errors).length === 0 };
}
async function cloud() { return await getSupabase(); }
function localSave(userId, value, id) {
  let rows = readLocal(userId);
  if (value.is_default) rows = rows.map((row) => ({ ...row, is_default: false }));
  const record = { ...value, id: id || crypto.randomUUID?.() || `addr-${Date.now()}`, user_id: userId, updated_at: now(), created_at: rows.find((r) => r.id === id)?.created_at || now() };
  rows = id ? rows.map((row) => row.id === id ? record : row) : [record, ...rows];
  if (!rows.some((row) => row.is_default)) rows = rows.map((row, index) => index === 0 ? { ...row, is_default: true } : row);
  writeLocal(userId, rows);
  return record;
}
export async function listAddresses(userId, options = {}) {
  const s = await cloud();
  if (!s) return readLocal(userId).sort((a,b) => Number(b.is_default)-Number(a.is_default));
  try {
    let query = s.from('addresses').select('*').eq('user_id', userId).order('is_default', { ascending: false }).order('updated_at', { ascending: false });
    if (options.signal && typeof query.abortSignal === 'function') query = query.abortSignal(options.signal);
    const { data, error } = await query;
    if (error) throw error;
    // A successful cloud response is authoritative even when the list is empty.
    // Otherwise addresses removed on another device can reappear from stale cache.
    const normalized = (data || []).map(normalizeRow);
    writeLocal(userId, normalized);
    return normalized;
  } catch (error) {
    // Only use the last known copy when the device is explicitly offline.
    // A cloud permission or network failure while online must not look like success.
    if (globalThis.navigator?.onLine === false) {
      return readLocal(userId).map(normalizeRow);
    }
    throw error;
  }
}
export async function saveAddress(userId, input, id, draftId) {
  const { value, errors, valid } = validateAddress(input);
  if (!valid) throw Object.assign(Error('Invalid address'), { code: 'VALIDATION', fields: errors });
  const s = await cloud();
  if (!s) return localSave(userId, value, id);
  const payload = cloudPayload(value, userId);
  // A default switch uses the existing transactional function. An update that
  // fails must leave the previously selected address available for checkout.
  if (value.is_default) delete payload.is_default;
  const table = s.from('addresses');
  const query = id ? table.update(payload).eq('id', id).eq('user_id', userId)
    : draftId ? table.upsert({ ...payload, id: draftId }, { onConflict: 'id' })
    : table.insert(payload);
  const { data, error } = await query.select().single();
  if (error) throw error;
  if (value.is_default) {
    const { error: defaultError } = await s.rpc('make_address_default', { p_address_id: data.id });
    if (defaultError) throw Object.assign(new Error('address_default_failed'), { savedId:data.id });
  }
  const record = normalizeRow(value.is_default ? { ...data, is_default:true } : data);
  const prior = readLocal(userId).filter(row => row.id !== record.id);
  writeLocal(userId, [record,...prior.map(row => record.is_default ? {...row,is_default:false}:row)]);
  return record;
}
export async function deleteAddress(userId, id) {
  const s = await cloud();
  if (s) {
    const { error } = await s.from('addresses').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
  }
  const remaining = readLocal(userId).filter(row=>row.id!==id);
  if (!s && remaining.length && !remaining.some(row=>row.is_default)) remaining[0]={...remaining[0],is_default:true};
  writeLocal(userId,remaining);
}
export async function setDefaultAddress(userId, id) {
  const s=await cloud();
  if(s) {
    const {error}=await s.rpc('make_address_default',{p_address_id:id});
    if(error) throw error;
  } else {
    const rows=readLocal(userId);
    if(!rows.some(row=>row.id===id))throw new Error('address_not_found');
    writeLocal(userId,rows.map(row=>({...row,is_default:row.id===id})));
  }
  return listAddresses(userId);
}
