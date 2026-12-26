import { safeRead, safeWrite, safeRemove } from './sync/storage';

export const journalKey = (scope) => 'lha-cash-pending:' + scope;
const recoveryLifetime = 30 * 60 * 1000;
const active = (time, lifetime) =>
  Number.isSafeInteger(time) && time > Date.now() && time <= Date.now() + lifetime;

function validLine(line) {
  return (
    typeof line?.key === 'string' &&
    line.key.length > 0 &&
    line.key.length <= 256 &&
    Number.isInteger(line.quantity) &&
    line.quantity > 0 &&
    line.quantity <= 99 &&
    (line.type === 'training' || line.type === 'product')
  );
}

// Keep a small, time-bounded confirmation journal, never a new write queue.
// No name, phone, email, delivery address, customer credentials or free text.
// Reconstruct owner fields from the independently scoped checkout draft.
export function readJournal(scope) {
  const key = journalKey(scope);
  // After a quota error the tab can hold a newer receipt than the last
  // shared write. Keep other tabs' independent attempts and prefer receipts
  // that already have the number returned by Center.
  let fallback;
  try {
    fallback = JSON.parse(sessionStorage.getItem(key));
  } catch {
    // A locked tab store does not invalidate a shared record.
  }
  const rows = [fallback, safeRead(key, null)]
    .flatMap((records) => (Array.isArray(records) ? records.slice(0, 8) : []))
    .filter(
      (row) =>
        active(row?.expires, recoveryLifetime) &&
        row.attempt?.scope === scope &&
        typeof row.attempt.id === 'string' &&
        Array.isArray(row.lines) &&
        row.lines.length &&
        row.lines.length <= 25 &&
        row.lines.every(validLine),
    )
    .sort((a, b) => Number(Boolean(b.number)) - Number(Boolean(a.number)) || b.expires - a.expires);
  return rows
    .filter((row, i) => rows.findIndex((r) => r.attempt.id === row.attempt.id) === i)
    .slice(0, 8);
}

function writeJournal(scope, rows) {
  const key = journalKey(scope);
  const saved = rows.length ? safeWrite(key, rows) : safeRemove(key);
  try {
    if (saved || !rows.length) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(rows));
  } catch {
    /* The active request identity remains in checkoutSession. */
  }
}

export const hasPendingCashAttempt = (scope) => readJournal(scope).length > 0;

// A receipt belongs to the line originally inserted, not a later line
// reusing its key. This local marker is never a business identifier.
export function purchaseMarker({ cartGeneration }) {
  return typeof cartGeneration === 'string' && /^[a-zA-Z0-9_:-]{1,128}$/.test(cartGeneration)
    ? { cartGeneration }
    : {};
}

// Keep only the opaque insertion IDs with the longer-lived claim. Key order
// is deterministic even if the customer reorders the bag or changes locale.
function lineOrder(items) {
  return items.map((item) => item.key).sort();
}
export function cashGenerations(items) {
  const keys = lineOrder(items);
  const markers = [];
  for (const item of items) markers[keys.indexOf(item.key)] = purchaseMarker(item).cartGeneration;
  return markers;
}

export function rememberCashAttempt(
  attempt,
  items,
  subtotal,
  shipping,
  number = undefined,
  duplicate = undefined,
) {
  const { scope, id, signature, intent, createdWithoutDb } = attempt;
  // An expired journal must never let a duplicate receipt adopt today's
  // insertion. A legacy attempt without markers can debit legacy lines only.
  const keys = lineOrder(items);
  const lines = items.map(
    ({
      key,
      type,
      id,
      sku,
      quantity,
      purchaseOption,
      price,
      cartGeneration,
      publicationRevision,
    }) => ({
      ...purchaseMarker({
        cartGeneration:
          duplicate === false ? cartGeneration : attempt.generations?.[keys.indexOf(key)],
      }),
      key,
      type,
      quantity: Number(quantity),
      ...(type === 'training'
        ? {
            productId: id,
            purchaseOption,
            unitPrice: price,
            ...(publicationRevision ? { publicationRevision } : {}),
            fulfillmentType: 'digital_training',
          }
        : { sku }),
    }),
  );
  if (!lines.every(validLine)) return;
  const rows = readJournal(scope);
  const prior = rows.find((row) => row.attempt.id === id);
  const record = {
    attempt: { scope, id, signature, intent, createdWithoutDb },
    // Until Center confirms this is a new purchase, a same-ID retry
    // remains associated with the original insertion, even if re-added.
    lines: duplicate !== false && prior ? prior.lines : lines,
    subtotal,
    shipping,
    number: number ?? prior?.number,
    expires: Date.now() + recoveryLifetime,
  };
  writeJournal(scope, [record, ...rows.filter((row) => row.attempt.id !== id).slice(0, 7)]);
  return duplicate === true ? record.lines : items;
}

export function forgetCashAttempt({ scope, id }) {
  writeJournal(
    scope,
    readJournal(scope).filter((row) => row.attempt.id !== id),
  );
}
