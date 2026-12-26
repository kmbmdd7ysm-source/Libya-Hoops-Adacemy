import { quantityLimit, validCartLine } from '../utils/cartLines';
import { trainingOrderLine } from '../utils/trainingLine';
import { safeRead, safeRemove, safeWrite } from './sync/storage';

// A navigation may discard a pending Web Lock. Keep only guest shopping
// intentions in this tab. A duplicated tab inherits sessionStorage, so require
// a shared, one-use claim as well. Neither value is a stock or payment grant.
const queue = 'lha-guest-adds';
const prefix = 'lha-guest-add:';
const lifetime = 120_000;

// Event registrations and account actions never enter this browser journal.
// A training selection must retain its exact period and reviewed edition.
function recoverable(item) {
  if (!validCartLine(item) || item.quantity > quantityLimit(item) || item.guestDebits !== undefined)
    return false;
  if (item.type === 'product') return true;
  return (
    item.type === 'training' &&
    item.key === `training:${item.id}:${item.purchaseOption ?? 'default'}` &&
    Boolean(trainingOrderLine({ ...item, productId: item.id, unitPrice: item.price }))
  );
}

function entries() {
  try {
    const rows = JSON.parse(sessionStorage.getItem(queue) || '[]');
    if (!Array.isArray(rows) || rows.length > 16) return [];
    return rows.filter((row) => {
      const { generation, item, expires } = row ?? {};
      return (
        typeof generation === 'string' &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(generation) &&
        Number.isSafeInteger(expires) &&
        recoverable(item)
      );
    });
  } catch {
    return [];
  }
}

function save(rows) {
  try {
    if (rows.length) sessionStorage.setItem(queue, JSON.stringify(rows));
    else sessionStorage.removeItem(queue);
    return true;
  } catch {
    return false;
  }
}

export function pendingGuestAdds(discard = false) {
  const now = Date.now();
  const current = entries();
  const pending = current.filter(({ generation, expires }) => {
    const key = prefix + generation;
    if (discard || expires <= now || expires > now + lifetime) {
      safeRemove(key);
      return false;
    }
    return safeRead(key, null) === expires;
  });
  if (pending.length !== current.length) save(pending);
  return pending;
}

export function stageGuestAdd({ generation, item }) {
  if (!recoverable(item)) return false;
  const rows = pendingGuestAdds();
  const expires = Date.now() + lifetime;
  if (rows.length === 16 || !safeWrite(prefix + generation, expires)) return false;
  // Write-only storage must fall back to the existing in-memory guest path.
  if (
    safeRead(prefix + generation, null) === expires &&
    save([...rows, { generation, item, expires }])
  )
    return true;
  safeRemove(prefix + generation);
  return false;
}

// Call only while owning the same lock as the cart write. No asynchronous
// work between taking the claim and committing against the latest basket.
export function claimGuestAdd(generation) {
  const key = prefix + generation;
  const expires = safeRead(key, null);
  if (!Number.isSafeInteger(expires) || !safeRemove(key)) return false;
  save(entries().filter((row) => row.generation !== generation));
  const now = Date.now();
  return expires > now && expires <= now + lifetime;
}
