const storageKey = 'lha-tracking-session-v1';
const legacyPrefix = 'lha-order-verification:';
const lifetime = 30 * 60 * 1000;
let current;
let legacyCleared = false;

function persist() {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(current));
  } catch {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* Reads stay scoped in memory. */
    }
  }
}

export function selectTrackingScope(userId) {
  const scope = userId || 'guest';
  if (!legacyCleared) {
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(legacyPrefix)) sessionStorage.removeItem(key);
      }
      legacyCleared = true;
    } catch {
      /* Older, unscoped records are never read. */
    }
  }
  if (!current) {
    try {
      current = JSON.parse(sessionStorage.getItem(storageKey));
    } catch {}
  }
  if (current?.scope !== scope || !Array.isArray(current.entries)) {
    current = { scope, entries: [] };
    persist();
  }
  const now = Date.now();
  const fresh = current.entries.filter(
    (entry) =>
      typeof entry?.email === 'string' &&
      typeof entry.number === 'string' &&
      /^LH-ORD-\d{7,}$/.test(entry.number) &&
      Number.isFinite(entry.expires) &&
      entry.expires > now &&
      entry.expires <= now + lifetime,
  );
  if (fresh.length !== current.entries.length) {
    current.entries = fresh;
    persist();
  }
  return current;
}

export function trackingEntry(userId, number) {
  return selectTrackingScope(userId).entries.find((entry) => entry.number === number);
}
export function trackingEmail(userId, number) {
  return trackingEntry(userId, number)?.email || '';
}
export function rememberTrackingEmail(userId, number, email) {
  if (!/^LH-ORD-\d{7,}$/.test(number) || typeof email !== 'string' || !email.trim()) return;
  const record = selectTrackingScope(userId);
  record.entries = [
    { number, email: email.trim().toLowerCase(), expires: Date.now() + lifetime },
    ...record.entries.filter((entry) => entry.number !== number),
  ].slice(0, 16);
  persist();
}
export function forgetTrackingEmail(userId, number) {
  const record = selectTrackingScope(userId);
  record.entries = record.entries.filter((entry) => entry.number !== number);
  persist();
}
