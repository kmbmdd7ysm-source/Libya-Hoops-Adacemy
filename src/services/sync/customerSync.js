import { fetchCloudState, upsertCloudState } from './cloudState';
import { customerLists, reconcileCustomerEdits, sameCustomerList } from './customerSnapshot';
import {
  rememberCustomerEdit,
  pendingCustomerEdits,
  acknowledgeCustomerEdits,
} from './customerEdits';
import { normalizeEventLines } from '../../utils/eventRegistration';
import { validCartLine } from '../../utils/cartLines';
import { mergeCartSnapshots } from './protocol';
import { pendingGuestCart, finishGuestCart } from '../checkoutSession';

const differs = (a, b) =>
  customerLists.some((field) => !sameCustomerList(field, a[field], b[field]));

function validReference(item) {
  const id = typeof item === 'string' ? item : item?.id;
  return typeof id === 'string' && id.trim().length > 0;
}

function validState(state) {
  if (!Number.isSafeInteger(state?.version) || state.version < 0) return false;
  return customerLists.every((field) => {
    const list = state[field];
    if (state.version === 0 && list === undefined) return true;
    return Array.isArray(list) && list.every(field === 'cart' ? validCartLine : validReference);
  });
}

// A coordinator belongs to one mounted account. The server's revision is the
// authority even when another tab or device writes during a slow request.
export function createCustomerSync(uid, initial, { apply, status, committed = () => {} }) {
  const controller = new AbortController();
  const { signal } = controller;
  let view = initial;
  let importingLocal = true;
  let active;
  let refreshQueued = false;

  async function drain() {
    status('syncing');
    try {
      let conflicts = 0;
      while (!signal.aborted) {
        refreshQueued = false;
        const batch = pendingCustomerEdits(uid);
        const remote = await fetchCloudState(uid, signal);
        if (signal.aborted) return;
        if (!validState(remote)) {
          throw new Error('Invalid customer state');
        }
        const guest = pendingGuestCart(uid);
        let next = importingLocal && !remote.version ? { ...initial } : { ...remote };
        const old = batch.legacy.at(-1);
        if (old?.base) next = reconcileCustomerEdits(old.base, old.payload, next);
        else if (old && !remote.version) next = { ...next, ...old.payload };
        if (guest.length) next.cart = mergeCartSnapshots(guest, next.cart);
        for (const edit of batch.edits) {
          // The edit journal stores paired, partial lists. A damaged or
          // missing list must not be interpreted as an intentional deletion.
          if (
            !validState({ ...edit.base, version: 0 }) ||
            !validState({ ...edit.payload, version: 0 }) ||
            customerLists.some(
              (field) => Object.hasOwn(edit.base, field) !== Object.hasOwn(edit.payload, field),
            )
          )
            throw new Error('Invalid customer state');
          next = reconcileCustomerEdits(edit.base, edit.payload, next);
        }
        if (Array.isArray(next.cart)) next.cart = normalizeEventLines(next.cart);
        if (!validState({ ...next, version: remote.version }))
          throw new Error('Invalid customer state');
        const changed = differs(remote, next);
        if (changed) {
          try {
            const version = remote.version + 1;
            const saved = await upsertCloudState(uid, { ...next, version }, signal);
            if (saved?.version !== version) throw new Error('Unconfirmed customer state version');
          } catch (error) {
            if (error.status === 409 && ++conflicts <= 3 && !signal.aborted) continue;
            throw error;
          }
        }
        if (signal.aborted) return;
        conflicts = 0;
        importingLocal = false;
        acknowledgeCustomerEdits(uid, batch);
        if (guest.length) finishGuestCart(uid);
        if (changed || guest.length || batch.edits.length || batch.legacy.length) committed();
        const pending = pendingCustomerEdits(uid);
        if (pending.edits.length || pending.legacy.length) {
          const acknowledged = new Set([...batch.edits, ...batch.legacy].map((item) => item.id));
          if ([...pending.edits, ...pending.legacy].some((item) => acknowledged.has(item.id))) {
            throw new Error('Local customer edits could not be acknowledged');
          }
          continue;
        }
        // Another tab can commit a revision while the previous read is pending.
        if (refreshQueued) continue;
        if (differs(view, next)) {
          view = next;
          apply(next);
        }
        status('synced');
        return;
      }
    } catch (error) {
      if (signal.aborted) return;
      status(navigator.onLine ? 'error' : 'offline');
      throw error;
    }
  }

  async function withLock() {
    let started = false;
    try {
      if (!navigator.locks?.request) return drain();
      await navigator.locks.request('lha-customer-sync:' + uid, { signal }, () => {
        started = true;
        return drain();
      });
    } catch (error) {
      // Private browsing can expose Web Locks yet deny acquisition. Central
      // revisions still guard concurrent writes. Never replay a failed drain.
      if (started) throw error;
      if (!signal.aborted) return drain();
    }
  }

  async function synchronize() {
    try {
      // sync() can be called again after drain returns but before the browser
      // releases its lock. Keep the shared promise alive through that refresh.
      do {
        await withLock();
      } while (refreshQueued && !signal.aborted);
    } finally {
      active = undefined;
    }
  }

  return {
    signal,
    stage(next) {
      if (signal.aborted || !rememberCustomerEdit(uid, view, next)) return false;
      view = next;
      status(navigator.onLine ? 'syncing' : 'offline');
      return true;
    },
    sync() {
      if (signal.aborted) return Promise.resolve();
      if (!navigator.onLine) {
        status('offline');
        return Promise.resolve();
      }
      if (active) {
        refreshQueued = true;
      } else {
        active = synchronize();
      }
      return active;
    },
    close() {
      controller.abort();
    },
  };
}
