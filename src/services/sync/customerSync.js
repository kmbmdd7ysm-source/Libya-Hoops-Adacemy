import { fetchCloudState, upsertCloudState } from './cloudState';
import { customerLists, reconcileCustomerEdits, sameCustomerList } from './customerSnapshot';
import {
  rememberCustomerEdit,
  pendingCustomerEdits,
  acknowledgeCustomerEdits,
} from './customerEdits';
import { normalizeEventLines } from '../../utils/eventRegistration';
import { mergeCartSnapshots } from './protocol';
import { pendingGuestCart, finishGuestCart } from '../checkoutSession';

const differs = (a, b) =>
  customerLists.some((field) => !sameCustomerList(field, a[field], b[field]));

// A coordinator belongs to one mounted account. The server's revision is the
// authority even when another tab or device writes during a slow request.
export function createCustomerSync(uid, initial, { apply, status, committed = () => {} }) {
  const controller = new AbortController();
  const { signal } = controller;
  let view = initial;
  let importingLocal = true;
  let active;

  async function drain() {
    status('syncing');
    try {
      let conflicts = 0;
      while (!signal.aborted) {
        const batch = pendingCustomerEdits(uid);
        const remote = await fetchCloudState(uid, signal);
        if (signal.aborted) return;
        if (
          !Number.isSafeInteger(remote?.version) ||
          remote.version < 0 ||
          (remote.version > 0 && customerLists.some((field) => !Array.isArray(remote[field])))
        ) {
          throw new Error('Invalid customer state');
        }
        const guest = pendingGuestCart(uid);
        let next = importingLocal && !remote.version ? { ...initial } : { ...remote };
        const old = batch.legacy.at(-1);
        if (old?.base) next = reconcileCustomerEdits(old.base, old.payload, next);
        else if (old && !remote.version) next = { ...next, ...old.payload };
        if (guest.length) next.cart = mergeCartSnapshots(guest, next.cart);
        for (const edit of batch.edits)
          next = reconcileCustomerEdits(edit.base, edit.payload, next);
        if (Array.isArray(next.cart)) next.cart = normalizeEventLines(next.cart);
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
      if (!active) {
        const work = navigator.locks?.request
          ? navigator.locks.request('lha-customer-sync:' + uid, { signal }, drain)
          : drain();
        active = work.finally(() => {
          active = undefined;
        });
      }
      return active;
    },
    close() {
      controller.abort();
    },
  };
}
