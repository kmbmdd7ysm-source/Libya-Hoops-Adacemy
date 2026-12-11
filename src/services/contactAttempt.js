// Persist only a time-limited request digest and random receipt key in this tab.
const storageKey = 'lha-contact-attempt';
const lifetime = 30 * 60 * 1000;
let inMemory;

export async function contactAttempt(payload) {
  const fields = Object.keys(payload)
    .filter((key) => key !== 'submittedAt')
    .sort();
  const canonical = JSON.stringify(fields.map((key) => [key, payload[key]]));
  if (!globalThis.crypto?.subtle) {
    if (inMemory?.canonical === canonical && inMemory.expires > Date.now()) return inMemory.id;
    if (!globalThis.crypto?.randomUUID) return null;
    inMemory = { canonical, id: crypto.randomUUID(), expires: Date.now() + lifetime };
    return inMemory.id;
  }
  const bytes = new TextEncoder().encode(canonical);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  let prior = inMemory;
  if (!prior) {
    try {
      prior = JSON.parse(sessionStorage.getItem(storageKey));
    } catch {
      /* Storage is optional. */
    }
  }
  if (
    prior?.digest === digest &&
    Number.isFinite(prior.expires) &&
    prior.expires > Date.now() &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(prior.id)
  ) {
    inMemory = prior;
    return prior.id;
  }
  inMemory = { id: crypto.randomUUID(), digest, expires: Date.now() + lifetime };
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(inMemory));
  } catch {
    /* Keep the in-memory attempt. */
  }
  return inMemory.id;
}

export function finishContactAttempt(id) {
  if (inMemory?.id !== id) return;
  inMemory = undefined;
  try {
    if (JSON.parse(sessionStorage.getItem(storageKey))?.id === id)
      sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage is optional. */
  }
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
  hash[6] = (hash[6] & 15) | 128;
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
