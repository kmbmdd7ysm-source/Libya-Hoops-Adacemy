import { purchaseMarker } from './cashJournal.js';
import { safeRead, safeRemove, safeWrite } from './sync/storage.js';

// A merchant tab can disappear before the return. Retain only a bounded
// projection, without credentials, redirect URLs, shopper fields or raw
// cart keys. The return route must never use this record by order number.
const backupKey = (scope) => 'lha-hosted-retry:' + scope;
function backups(scope) {
  const rows = safeRead(backupKey(scope), []);
  return Array.isArray(rows)
    ? rows.slice(0, 8).filter((row) => row?.expires > Date.now() && row.attempt?.scope === scope)
    : [];
}

export function hostedBackup(scope, signature) {
  return backups(scope).find((row) => row.attempt.signature === signature);
}

export function hostedGenerations(items) {
  return items.map((line) => purchaseMarker(line).cartGeneration);
}

export function updateHostedBackup(record, remove = false) {
  const { order, attempt, amountMinor, expires, lines, cleanupPending } = record;
  const { scope, id, signature, createdWithoutDb } = attempt;
  const key = backupKey(scope);
  const rows = backups(scope).filter((row) => row.attempt.id !== id);
  if (!remove)
    rows.unshift({
      order,
      attempt: { scope, id, signature, createdWithoutDb: createdWithoutDb === true },
      amountMinor,
      expires,
      cleanupPending: cleanupPending === true,
      generations: hostedGenerations(lines),
    });
  if (rows.length) safeWrite(key, rows.slice(0, 8));
  else safeRemove(key);
}
