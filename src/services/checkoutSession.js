import { mergeCartSnapshots } from './sync/protocol';
import { readScoped, writeScoped, safeRead, safeWrite, safeRemove } from './sync/storage';
import { rememberGuestTransfer } from './sync/customerEdits';
import { STORAGE_KEYS } from '../config';
import { trainingOrderLine } from '../utils/trainingLine.js';
import { canonicalVariantSku } from '../utils/variantSku';
import { readCartLines } from '../utils/cartLines';

import { hostedBackup, hostedGenerations } from './hostedJournal';
import { cashGenerations, forgetCashAttempt, readJournal } from './cashJournal';
export { hasPendingCashAttempt } from './cashJournal';

const duration = 30 * 60 * 1000;
function isCurrent(expires) {
  const now = Date.now();
  return Number.isFinite(expires) && expires > now && expires <= now + duration;
}
function read(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
const draftKey = (userId) => 'lha-checkout-form:' + (userId || 'guest');
const draftFields = [
  'email',
  'firstName',
  'lastName',
  'country',
  'address',
  'apartment',
  'city',
  'state',
  'postal',
  'phone',
];
function checkoutForm(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const fields = draftFields.filter((key) => typeof value[key] === 'string');
  return fields.length ? Object.fromEntries(fields.map((key) => [key, value[key]])) : null;
}
export function readCheckoutDraft(userId) {
  const saved = read(draftKey(userId));
  const form = checkoutForm(saved?.form);
  if (form && isCurrent(saved.expires)) return form;
  write(draftKey(userId), null);
  return null;
}
let draftRevision = 0;
export function saveCheckoutDraft(userId, form) {
  const fields = checkoutForm(form);
  const revision = ++draftRevision;
  const saved = write(
    draftKey(userId),
    fields ? { form: fields, expires: Date.now() + duration, revision } : null,
  );
  return saved && fields ? revision : null;
}
export function currentCheckoutDraft(userId, revision) {
  return !!revision && read(draftKey(userId))?.revision === revision;
}
export function clearCheckoutDraft(userId, revision = undefined) {
  if (revision !== undefined && !currentCheckoutDraft(userId, revision)) return;
  write(draftKey(userId), null);
}
const handoff = 'lha-checkout-sign-in';
let pendingClaim;
export function prepareCheckoutSignIn() {
  pendingClaim = undefined;
  write(handoff, Date.now() + duration);
}
// A reset link can be opened in an unrelated browser. Only an explicit
// checkout handoff in this tab may move a guest draft to a verified owner.
// Keep existing account drafts and the original expiry, never transfer consent.
export function resumeRecoveredCheckout(user) {
  const expires = read(handoff);
  if (!isCurrent(expires)) return;
  const draft = read(draftKey(null));
  const form = checkoutForm(draft?.form);
  if (
    !user?.id ||
    !user.email_confirmed_at ||
    (form?.email && form.email.trim().toLowerCase() !== user.email.trim().toLowerCase())
  ) {
    write(handoff, null);
    return;
  }
  // Claim before navigation so a different login cannot inherit this transfer.
  if (!write(handoff, { expires, userId: user.id })) {
    write(handoff, null);
    return;
  }
  if (!form?.email || !isCurrent(draft.expires) || readCheckoutDraft(user.id)) return;
  if (
    !write(draftKey(user.id), {
      form: { ...form, email: user.email },
      expires: draft.expires,
      revision: ++draftRevision,
    })
  )
    write(handoff, null);
}
export function releaseCheckoutClaim(userId) {
  if (!userId) return;
  if (pendingClaim?.userId === userId) pendingClaim = undefined;
  if (read(handoff)?.userId === userId) write(handoff, null);
}
export function pendingGuestCart(userId) {
  const entry = read('lha-cart-handoff:' + userId);
  return isCurrent(entry?.expires) ? readCartLines(entry.cart) : [];
}
export function finishGuestCart(userId) {
  write('lha-cart-handoff:' + userId, null);
}

export function readCheckoutCart(userId) {
  const saved = readScoped(STORAGE_KEYS.cart, userId, [], null);
  const existing = readCartLines(saved);
  if (!userId) return existing;
  const transfer = pendingClaim ?? read(handoff);
  const expires = transfer?.expires ?? transfer;
  if (!isCurrent(expires)) return existing;
  // A failed edit write leaves the guest bag intact. Only the login that
  // claimed it may retry the transfer, even if the account changes in this tab.
  if (typeof transfer === 'number') {
    if (!write(handoff, { expires, userId })) {
      // A quota error can leave the unscoped login marker readable. Retire
      // that marker and let only the original login retry in this tab.
      pendingClaim = { expires, userId };
      write(handoff, null);
      return existing;
    }
  } else if (transfer.userId !== userId) return existing;
  const source = readScoped(STORAGE_KEYS.cart, null, [], null);
  // If storage is locked we cannot distinguish a missing item from a
  // customer deletion. Keep both snapshots and the scoped claim intact.
  if (!Array.isArray(saved) || !Array.isArray(source)) return existing;
  const guest = readCartLines(source);
  const merged = mergeCartSnapshots(guest, existing);
  if (
    // Persist the original comparison base before replacing the account cache.
    rememberGuestTransfer(userId, existing, guest) &&
    writeScoped(STORAGE_KEYS.cart, userId, merged)
  ) {
    pendingClaim = undefined;
    write(handoff, null);
    writeScoped(STORAGE_KEYS.cart, null, []);
    clearCheckoutDraft(null);
  }
  return merged;
}

// Each read/write transaction serializes tabs on this origin. The record contains
// only request digests and opaque attempt/insertion IDs, never checkout form fields.
/** @param {string} key @param {Function} update @param {{intentKey?: string, legacyIntentKey?: string, priorId?: string, finishing?: boolean}} [options] */
async function updateAttempt(
  key,
  update,
  { intentKey, legacyIntentKey, finishing = false, priorId } = {},
) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('lha-checkout', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('attempts');
    // Another tab can hold the previous database version open indefinitely.
    // Fall back to the same tab's attempt and close any late connection.
    let abandoned = false;
    const unavailable = () => {
      abandoned = true;
      clearTimeout(timer);
      reject(new Error('checkout_storage_unavailable'));
    };
    const timer = setTimeout(unavailable, 4000);
    open.onblocked = open.onerror = unavailable;
    open.onsuccess = () => {
      clearTimeout(timer);
      if (abandoned) open.result.close();
      else resolve(open.result);
    };
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('attempts', 'readwrite');
      const store = tx.objectStore('attempts');
      let result;
      function updateRecord(recordKey, clearIndex = false) {
        const get = store.get(recordKey);
        get.onsuccess = () => {
          const change = update(get.result, recordKey);
          result = change.result;
          if (change.record) {
            store.put(change.record, recordKey);
            if (clearIndex) store.delete(intentKey);
          }
        };
      }
      function resolveRecord(indexKey = intentKey) {
        if (!intentKey) return updateRecord(key);
        const lookup = store.get(indexKey);
        lookup.onsuccess = () => {
          if (finishing) {
            return updateRecord(key, lookup.result === key);
          }
          // Both versions complete the same record, including an in-flight order
          // started by a tab that still uses the previous quote-based key.
          const prefix = key.slice(0, key.lastIndexOf(':') + 1);
          const pointer = lookup.result;
          const trusted =
            typeof pointer === 'string' &&
            pointer.startsWith(prefix) &&
            validDigest(pointer.slice(prefix.length));
          // Migrate only a pointer from this account, atomically with the record.
          if (!trusted && indexKey === intentKey && legacyIntentKey)
            return resolveRecord(legacyIntentKey);
          const recordKey = trusted ? pointer : key;
          if (trusted && indexKey !== intentKey) store.delete(indexKey);
          if (!trusted || indexKey !== intentKey) store.put(recordKey, intentKey);
          updateRecord(recordKey);
        };
      }
      if (priorId && intentKey && !finishing) {
        const priorRecord = store.get(key);
        priorRecord.onsuccess = () => {
          // A late reply belongs to its original order even if another tab
          // already started an identical purchase.
          if (priorRecord.result?.completed === priorId) updateRecord(key);
          else resolveRecord();
        };
      } else resolveRecord();
      const timer = setTimeout(() => {
        try {
          tx.abort();
        } catch {
          // The browser may already have committed it.
        }
        reject(new Error('checkout_storage_unavailable'));
      }, 4000);
      tx.oncomplete = () => {
        clearTimeout(timer);
        resolve(result);
      };
      tx.onabort = () => {
        clearTimeout(timer);
        reject(tx.error || new Error('checkout_storage_unavailable'));
      };
    });
  } finally {
    db.close();
  }
}

async function digest(request) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(request)),
  );
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
}

export function cashOrderIdentity({ customer, shipping, items }) {
  const text = (value) => String(value ?? '').trim();
  const quantities = new Map();
  for (const item of items) {
    const sku =
      item.type === 'training'
        ? trainingOrderLine({ ...item, productId: item.id ?? item.productId })?.sku
        : canonicalVariantSku(text(item.sku).toUpperCase());
    if (item.type === 'training' && !sku) throw new Error('invalid_training_identity');
    quantities.set(sku, (quantities.get(sku) || 0) + Number(item.quantity));
  }
  // The form joins both raw fields. Match the center's trimmed name parts
  // without changing whitespace within either field or any distinct recipient.
  const name = text(customer.name);
  const joined = `${shipping?.firstName ?? ''} ${shipping?.lastName ?? ''}`.trim();
  const recipient = [text(shipping?.firstName), text(shipping?.lastName)].filter(Boolean).join(' ');
  return {
    email: text(customer.email).toLowerCase(),
    name: name === joined ? recipient : name,
    phone: text(customer.phone),
    delivery: [
      'firstName',
      'lastName',
      'line1',
      'apartment',
      'city',
      'state',
      'postal',
      'country',
    ].map((field) => text(shipping?.[field])),
    lines: Array.from(quantities).sort(([a], [b]) => a.localeCompare(b, 'en')),
  };
}

// A local journal can only locate an attempt. Authorization and purchase
// status always come from the read-only Center recovery route.
export async function matchesCashAttempt(scope, attempt, payload) {
  return (
    attempt?.scope === scope &&
    validId(attempt.id) &&
    validDigest(attempt.signature) &&
    validDigest(attempt.intent) &&
    !completedAttempts.has(attempt.id) &&
    attempt.intent === (await digest(cashOrderIdentity(payload)))
  );
}

// Previous versions hashed the untrimmed join. Recompute it from the original
// form, or account for a single stray space already removed by autofill. All
// delivery fields, SKUs, quantities and contact data remain part of the digest.
function previousNameIntent(request, cashIntent) {
  const [first, last] = cashIntent?.delivery ?? [];
  if (!first || !last || cashIntent.name !== first + ' ' + last) return;
  const raw = request?.shipping;
  if (
    typeof raw?.firstName !== 'string' ||
    typeof raw?.lastName !== 'string' ||
    raw.firstName.trim() !== first ||
    raw.lastName.trim() !== last
  )
    return;
  const joined = (raw.firstName + ' ' + raw.lastName).trim();
  const name = joined === cashIntent.name ? first + '  ' + last : joined;
  return digest({ ...cashIntent, name });
}

// Bounded, tab-local backup for a confirmation received during an IndexedDB
// outage. Keep only random IDs, never the request, customer or cart.
const completedAttempts = new Map();
const validDigest = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const validId = (id) =>
  typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

// An outage during completion can leave an active ID in IndexedDB after the
// receipt has been settled. Keep only the last opaque IDs missed by that store
// so a later tab does not attach a new purchase to an already settled order.
const retiredKey = (scope) => 'lha-checkout-retired:' + scope;
function retiredIds(scope) {
  const ids = safeRead(retiredKey(scope), []);
  return Array.isArray(ids) ? ids.slice(-128).filter(validId) : [];
}

// A different cart can be submitted before the first receipt is recovered.
// Keep only bounded IDs and digests, with the newest record readable by older tabs.
const failedWrites = new Map();
// Some browsers deny IndexedDB while same-origin storage and Web Locks
// still work. Mirror only opaque identifiers. Contact data stays out of this
// fallback, and an unavailable store never authorizes completing an order.
const sharedLifetime = 24 * 60 * 60 * 1000;
function sharedKey(scope, intent, signature) {
  return 'lha-checkout-shared:' + scope + ':' + (intent || signature);
}
function sharedAttempt(scope, intent, signature) {
  const key = sharedKey(scope, intent, signature);
  let record = safeRead(key, null);
  if (!record) return;
  if (
    record.scope === scope &&
    Number.isSafeInteger(record.expires) &&
    record.expires <= Date.now()
  ) {
    // A second tab can renew an expired mirror while we are reading it.
    // Honor its new active attempt instead of overwriting it with a fresh ID.
    record = safeRead(key, record);
  }
  const now = Date.now();
  if (
    record.scope === scope &&
    record.intent === intent &&
    (intent || record.signature === signature) &&
    validDigest(record.signature) &&
    validId(record.id) &&
    Number.isSafeInteger(record.expires) &&
    record.expires > now &&
    record.expires <= now + sharedLifetime &&
    !completedAttempts.has(record.id)
  )
    return record;
}
function mirrorAttempt({ id, scope, signature, intent, generations, createdWithoutDb = false }) {
  return safeWrite(sharedKey(scope, intent, signature), {
    id,
    scope,
    signature,
    intent,
    generations,
    createdWithoutDb,
    expires: Date.now() + sharedLifetime,
  });
}
function forgetSharedAttempt({ id, scope, intent, signature }) {
  const key = sharedKey(scope, intent, signature);
  if (safeRead(key, null)?.id === id) safeRemove(key);
}
async function claimCheckout(key, claim) {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) {
    let entered = false;
    try {
      return await locks.request(key, { signal: AbortSignal.timeout(4000) }, () => {
        entered = true;
        return claim(true);
      });
    } catch (error) {
      // A held lock must not be bypassed by creating an unrelated second key.
      if (entered || error?.name === 'TimeoutError' || error?.name === 'AbortError') throw error;
    }
  }
  return claim();
}
function savedAttempts(key, scope) {
  const latest = failedWrites.get(key) ?? read(key);
  const older = Array.isArray(latest?.older) ? latest.older.slice(0, 7) : [];
  return [latest, ...older].filter(
    (a) =>
      validId(a?.id) &&
      validDigest(a.signature) &&
      (a.scope === undefined || a.scope === scope) &&
      !completedAttempts.has(a.id),
  );
}
function persistAttempts(key, records) {
  const [latest, ...previous] = records;
  const summary = ({ id, scope, signature, intent, generations, createdWithoutDb }) => ({
    id,
    scope,
    signature,
    intent,
    generations,
    createdWithoutDb,
  });
  const value = latest ? { ...summary(latest), older: previous.slice(0, 7).map(summary) } : null;
  if (write(key, value)) failedWrites.delete(key);
  else {
    failedWrites.set(key, value);
    if (failedWrites.size > 8) failedWrites.delete(failedWrites.keys().next().value);
  }
}

export async function checkoutAttempt(
  request,
  userId,
  prior,
  previousRequest = undefined,
  cashIntent = undefined,
  cartItems = undefined,
) {
  const signature = await digest(request);
  const intent = cashIntent ? await digest(cashIntent) : undefined;
  const legacyIntent = await previousNameIntent(request, cashIntent);
  const scope = userId || 'guest';
  const key = 'lha-checkout-attempt:' + scope;
  const shared = Boolean(intent || ['online', 'bank_transfer'].includes(request?.method));
  // Serialize the entire identity claim, including an IndexedDB timeout,
  // fallback selection and mirror publication. Another tab may open the
  // database successfully while the earlier tab is switching to fallback.
  async function claim(locked = false) {
    const retired = retiredIds(scope);
    const recent = savedAttempts(key, scope).filter((a) => !retired.includes(a.id));
    if (
      prior?.scope === scope &&
      validId(prior.id) &&
      validDigest(prior.signature) &&
      completedAttempts.get(prior.id) !== 'inactive'
    )
      recent.unshift(prior);
    const sameAttempt = (a) =>
      intent && a.intent
        ? a.intent === intent || a.intent === legacyIntent
        : a.signature === signature;
    let last = recent.find(sameAttempt);
    if (!last && previousRequest && recent.length) {
      const legacySignature = await digest(previousRequest);
      last = recent.find((a) => !(intent && a.intent) && a.signature === legacySignature);
    }
    function sharedClaim(known) {
      const mirrored = sharedAttempt(scope, intent, signature);
      if (mirrored && !retired.includes(mirrored.id)) return mirrored;
      if (known) return known;
      // A quota error can spare the small journal but lose the mirror.
      // Reuse the original ID only for an exact match of the owner and cart.
      if (!intent) {
        const pending = hostedBackup(scope, signature);
        if (
          pending &&
          !pending.cleanupPending &&
          validId(pending.attempt.id) &&
          !retired.includes(pending.attempt.id) &&
          !completedAttempts.has(pending.attempt.id)
        )
          return { ...pending.attempt, generations: pending.generations };
        return;
      }
      const row = readJournal(scope).find(
        ({ attempt }) =>
          attempt.intent === intent &&
          validId(attempt.id) &&
          validDigest(attempt.signature) &&
          !retired.includes(attempt.id) &&
          !completedAttempts.has(attempt.id),
      );
      if (row) return { ...row.attempt, generations: cashGenerations(row.lines) };
    }
    if (!last && shared) last = sharedClaim();
    if (last && completedAttempts.has(last.id)) return last;
    const matches = Boolean(last);
    const candidate = matches ? last.id : crypto.randomUUID();
    const generations = matches
      ? last.generations
      : cartItems && (intent ? cashGenerations(cartItems) : hostedGenerations(cartItems));
    const recordKey = key + ':' + (matches && intent && last.intent ? last.signature : signature);
    let attempt;
    let transactional = true;
    try {
      attempt = await updateAttempt(
        recordKey,
        (record, storedKey) => {
          const result = {
            signature: storedKey.slice(key.length + 1),
            id: candidate,
            intent,
            generations,
          };
          if (matches && candidate === record?.completed) return { result };
          if (
            validId(record?.active) &&
            !completedAttempts.has(record.active) &&
            !retired.includes(record.active)
          )
            return { result: { ...result, id: record.active, generations: record.generations } };
          return {
            result,
            record: {
              active: candidate,
              generations,
              completed: record?.active || record?.completed,
            },
          };
        },
        {
          intentKey: intent ? key + ':cod:' + intent : undefined,
          legacyIntentKey: legacyIntent ? key + ':cod:' + legacyIntent : undefined,
          priorId: matches ? candidate : undefined,
        },
      );
    } catch {
      transactional = false;
      // A concurrent call may have saved the same intent during the failed open.
      const fallback =
        (shared ? sharedClaim(last) : null) ??
        last ??
        savedAttempts(key, scope).find((a) => !retired.includes(a.id) && sameAttempt(a));
      attempt = {
        signature: fallback?.signature ?? recordKey.slice(key.length + 1),
        id: fallback?.id ?? candidate,
        generations: fallback ? fallback.generations : generations,
        intent,
        createdWithoutDb: !fallback || fallback.createdWithoutDb === true,
      };
    }
    const scoped = { ...attempt, scope };
    if (shared) {
      // Some WebViews reject reads but accept writes. Preserve any unseen
      // claim and verify a fallback ID can actually be read from another tab.
      const unreadable = Symbol();
      const mirrored =
        (transactional ||
          safeRead(sharedKey(scope, intent, signature), null, unreadable) !== unreadable) &&
        mirrorAttempt(scoped);
      // A tab-local key cannot serialize two purchases during a storage
      // outage. Keep it available for recovery, but do not authorize a new
      // write until IDB or a lock-protected shared mirror has accepted it.
      if (
        !transactional &&
        (!locked || !mirrored || sharedAttempt(scope, intent, signature)?.id !== scoped.id)
      )
        scoped.uncoordinated = true;
    }
    const others = savedAttempts(key, scope).filter((a) => a.id !== scoped.id);
    persistAttempts(key, [scoped, ...others]);
    return scoped;
  }
  return shared ? claimCheckout(sharedKey(scope, intent, signature), claim) : claim();
}

// An inactive order is terminal but was not purchased by this submission.
// Retire only the exact pending ID under its owner. Never rotate on timeouts,
// an unrelated conflict, or a response for another tab's newer checkout.
export async function retireInactiveOrder(scope, id, verified = undefined) {
  const attempt =
    savedAttempts('lha-checkout-attempt:' + scope, scope).find((a) => a.id === id) ??
    (verified?.scope === scope &&
    verified.id === id &&
    validId(id) &&
    validDigest(verified.signature)
      ? verified
      : null);
  if (attempt) {
    await finishAttempt(scope, attempt, 'inactive');
    if (attempt.intent) forgetCashAttempt(attempt);
  }
}

export function completeCheckoutAttempt(userId, attempt) {
  return finishAttempt(userId, attempt, 'confirmed');
}

async function finishAttempt(userId, attempt, outcome) {
  const scope = userId || 'guest';
  if (attempt?.scope !== scope || !attempt.id) return false;
  const key = 'lha-checkout-attempt:' + scope;
  let first;
  try {
    first = await updateAttempt(
      key + ':' + attempt.signature,
      (record) => {
        if (record && record.active !== attempt.id) {
          // A new attempt created without IndexedDB may find a completed
          // predecessor when storage recovers. Never replace an active order.
          if (
            record.active ||
            record.completed === attempt.id ||
            !attempt.createdWithoutDb ||
            !savedAttempts(key, scope).some((record) => record.id === attempt.id)
          )
            return { result: false };
        }
        return { result: true, record: { completed: attempt.id } };
      },
      { intentKey: attempt.intent ? key + ':cod:' + attempt.intent : undefined, finishing: true },
    );
  } catch {
    first = true;
    if (validId(attempt.id)) {
      const retired = retiredIds(scope);
      if (retired.includes(attempt.id)) first = false;
      else safeWrite(retiredKey(scope), [...retired, attempt.id].slice(-128));
    }
  }
  const pending = savedAttempts(key, scope);
  if (completedAttempts.has(attempt.id)) first = false;
  else completedAttempts.set(attempt.id, outcome);
  forgetSharedAttempt(attempt);
  if (completedAttempts.size > 250) completedAttempts.delete(completedAttempts.keys().next().value);
  if (pending.some((a) => a.id === attempt.id))
    persistAttempts(
      key,
      pending.filter((a) => a.id !== attempt.id),
    );
  return first;
}
