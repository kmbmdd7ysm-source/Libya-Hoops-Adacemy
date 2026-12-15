// Persist only time-limited digests and random receipt keys in this tab.
// A second unresolved inquiry must not evict the first after a lost reply.
const storageKey = 'lha-contact-attempt';
const lifetime = 30 * 60 * 1000;
const maxPending = 8;
let pending;
let volatile;

function uuid(hash, version) {
  hash[6] = (hash[6] & 15) | (version << 4);
  hash[8] = (hash[8] & 63) | 128;
  const hex = Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

function randomKey() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  if (globalThis.crypto?.getRandomValues)
    return uuid(crypto.getRandomValues(new Uint8Array(16)), 4);
  return null;
}

function loadAttempts() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    const entries = [saved, ...(Array.isArray(saved?.pending) ? saved.pending : [])];
    return entries
      .slice(0, maxPending)
      .filter(
        (entry) =>
          typeof entry?.id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entry.id) &&
          typeof entry.digest === 'string' &&
          /^[a-f0-9]{64}$/.test(entry.digest) &&
          Number.isFinite(entry.expires),
      )
      .map(({ id, digest, expires }) => ({ id, digest, expires }));
  } catch {
    return [];
  }
}

function saveAttempts() {
  try {
    // Keep the most recent entry readable by previous versions of the site.
    const [latest, ...rest] = pending;
    if (!latest) sessionStorage.removeItem(storageKey);
    else sessionStorage.setItem(storageKey, JSON.stringify({ ...latest, pending: rest }));
  } catch {
    // The bounded in-memory list remains usable until the tab closes.
  }
}

export async function contactAttempt(payload) {
  const fields = Object.keys(payload)
    .filter((key) => key !== 'submittedAt')
    .sort();
  const canonical = JSON.stringify(fields.map((key) => [key, payload[key]]));
  if (volatile?.canonical === canonical && volatile.expires > Date.now()) return volatile.id;
  let bytes;
  try {
    bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  } catch {
    // No digest support. Never fall back to storing the original message in Web Storage.
    const id = randomKey();
    if (id) volatile = { canonical, id, expires: Date.now() + lifetime };
    return id;
  }
  const digest = Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const now = Date.now();
  pending = (pending ?? loadAttempts()).filter(
    (item) => item.expires > now && item.expires <= now + lifetime,
  );
  const prior = pending.find((item) => item.digest === digest);
  if (prior) return prior.id;
  const id = randomKey();
  if (!id) return null;
  pending = [{ id, digest, expires: now + lifetime }, ...pending].slice(0, maxPending);
  saveAttempts();
  return id;
}

export function finishContactAttempt(id) {
  if (volatile?.id === id) volatile = undefined;
  if (!pending?.some((item) => item.id === id)) return;
  pending = pending.filter((item) => item.id !== id);
  saveAttempts();
}

// Existing queue rows already have their own identity. A namespaced UUIDv8 lets two
// tabs recover the same row even if their first receipts were lost or Web Locks are absent.
export async function queuedContactAttempt(item) {
  const name = JSON.stringify([
    'lha-contact-queue-v3',
    item.id,
    Object.keys(item.body)
      .sort()
      .map((key) => [key, item.body[key]]),
  ]);
  const hash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name)),
  );
  return uuid(hash, 8);
}
