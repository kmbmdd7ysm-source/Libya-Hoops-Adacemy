import { isSupportedDisplayCurrency } from '../../config/commerce';
import { isSupportedCountryCode } from '../../data/countries';
import {
  clearPendingCommercePreference,
  readPendingCommercePreference,
} from '../commercePreferences';
import { updateCommercePreferences } from './cloudState';
import { mutationId } from './protocol';
import { safeRead, safeWrite, scopeKey } from './storage';

const fields = ['preferredCountry', 'preferredCurrency'];
const key = (uid, field) => scopeKey('lha-commerce-edit-' + field, uid);
const memory = new Map();
const acknowledgments = new Map();

export function discardPreferenceEdits(uid) {
  for (const field of fields) {
    memory.delete(key(uid, field));
    acknowledgments.delete(key(uid, field));
  }
}

function current(uid, field) {
  const name = key(uid, field);
  const edit = memory.get(name) || safeRead(name, null);
  const valid = field === 'preferredCurrency' ? isSupportedDisplayCurrency : isSupportedCountryCode;
  return typeof edit?.id === 'string' && valid(edit.value) ? edit : null;
}
function pending(uid) {
  const entries = fields
    .map((field) => [field, current(uid, field)])
    .filter(
      ([field, edit]) =>
        edit &&
        edit.id !== acknowledgments.get(key(uid, field)) &&
        edit.id !== safeRead(key(uid, field) + ':saved', null),
    );
  return Object.fromEntries(entries);
}

// Per-field receipts let an older save finish without discarding a newer choice.
export function createPreferenceSync(uid, status) {
  const controller = new AbortController();
  const { signal } = controller;
  let active;
  let queued = false;
  const legacy = readPendingCommercePreference(uid);
  for (const field of fields) {
    if (legacy?.[field] && !current(uid, field)) stage({ [field]: legacy[field] });
  }
  if (legacy && fields.every((field) => !legacy[field] || safeRead(key(uid, field), null)))
    clearPendingCommercePreference(uid);
  function stage(patch) {
    if (signal.aborted) return;
    for (const field of fields) {
      const valid =
        field === 'preferredCurrency' ? isSupportedDisplayCurrency : isSupportedCountryCode;
      if (!valid(patch[field])) continue;
      const name = key(uid, field),
        edit = { id: mutationId(), value: patch[field] };
      if (safeWrite(name, edit)) memory.delete(name);
      else memory.set(name, edit);
    }
    status(navigator.onLine ? 'syncing' : 'offline');
  }
  async function drain() {
    while (!signal.aborted) {
      const batch = pending(uid);
      if (!Object.keys(batch).length) {
        status('synced');
        return;
      }
      const patch = Object.fromEntries(
        Object.entries(batch).map(([field, edit]) => [field, edit.value]),
      );
      const profile = await updateCommercePreferences(uid, patch, signal);
      if (signal.aborted) return;
      if (
        (patch.preferredCurrency && profile?.preferred_currency !== patch.preferredCurrency) ||
        (patch.preferredCountry && profile?.preferred_country !== patch.preferredCountry)
      ) {
        throw Error('Central preference write was not confirmed');
      }
      for (const [field, edit] of Object.entries(batch)) {
        const name = key(uid, field);
        if (memory.get(name)?.id === edit.id && safeWrite(name, edit)) memory.delete(name);
        acknowledgments.set(name, edit.id);
        if (safeWrite(name + ':saved', edit.id) && !memory.has(name)) acknowledgments.delete(name);
      }
    }
  }
  async function synchronize() {
    try {
      do {
        queued = false;
        let started = false;
        if (!navigator.locks?.request) await drain();
        else {
          try {
            await navigator.locks.request('lha-commerce:' + uid, { signal }, () => {
              started = true;
              return drain();
            });
          } catch (error) {
            if (started) throw error;
            if (!signal.aborted) await drain();
          }
        }
      } while (queued && !signal.aborted);
    } catch (error) {
      if (!signal.aborted) {
        status(navigator.onLine ? 'error' : 'offline');
        throw error;
      }
    } finally {
      active = undefined;
    }
  }
  function sync() {
    if (signal.aborted) return Promise.resolve();
    if (!navigator.onLine) {
      status('offline');
      return Promise.resolve();
    }
    if (active) queued = true;
    else active = synchronize();
    return active;
  }
  return {
    uid,
    stage,
    sync,
    signal,
    close: () => controller.abort(),
    pending: () =>
      Object.fromEntries(Object.entries(pending(uid)).map(([field, edit]) => [field, edit.value])),
  };
}
