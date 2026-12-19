import { fetchCloudState, upsertCloudState } from './cloudState';
import {
  applyPurchase,
  cartEditWindow,
  customerLists,
  reconcileCustomerEdits,
  sameCustomerList,
} from './customerSnapshot';
import {
  rememberCustomerEdit,
  pendingCustomerEdits,
  persistVolatileEdits,
  acknowledgeCustomerEdits,
  bindClear,
  rememberClear,
} from './customerEdits';
import { normalizeEventLines } from '../../utils/eventRegistration';
import { validCartLine } from '../../utils/cartLines';
import { mergeCartSnapshots } from './protocol';
import { pendingGuestCart, finishGuestCart } from '../checkoutSession';

const differs = (a, b) =>
  customerLists.some((field) => !sameCustomerList(field, a[field], b[field]));

const limits = { cart: 99, wishlist: 256, compare: 4, recentlyViewed: 24 };
const byteSize = (value) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

// Match the exact central JSON contract, in bytes rather than UTF-16 units.
// Never trim a list to fit. Commit other lists against the same revision and
// retain the local oversized edit until a later change makes it admissible.
export function planStateWrite(remote, next) {
  const deferred = new Set();
  const state = { ...next, version: remote.version + 1 };
  function defer(field) {
    state[field] = remote[field] ?? [];
    if (field === 'cart') {
      if (remote.purchaseReceipts) state.purchaseReceipts = remote.purchaseReceipts;
      else delete state.purchaseReceipts;
      if (remote.cartEditReceipts) state.cartEditReceipts = remote.cartEditReceipts;
      else delete state.cartEditReceipts;
    }
    deferred.add(field);
  }
  for (const field of customerLists) {
    state[field] ??= [];
    if (state[field].length > limits[field]) defer(field);
  }
  if (byteSize(state) > 80000) {
    const growth = (field) => byteSize(state[field]) - byteSize(remote[field] ?? []);
    for (const field of [...customerLists].sort((a, b) => growth(b) - growth(a))) {
      if (
        growth(field) > 0 ||
        (field === 'cart' &&
          (state.purchaseReceipts !== remote.purchaseReceipts ||
            state.cartEditReceipts !== remote.cartEditReceipts))
      )
        defer(field);
      if (byteSize(state) <= 80000) break;
    }
    if (byteSize(state) > 80000) throw Error('Customer state exceeds the central limit');
  }
  return { state, deferred };
}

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
      const appliedEdits = new Set();
      const appliedOrders = new Set();
      while (!signal.aborted) {
        refreshQueued = false;
        const batch = pendingCustomerEdits(uid);
        // One write must not evict its own replay markers. A long offline
        // journal drains in ordered, individually acknowledged revisions.
        batch.edits = batch.edits.slice(0, cartEditWindow);
        const remote = await fetchCloudState(uid, signal);
        if (signal.aborted) return;
        if (!validState(remote)) {
          throw new Error('Invalid customer state');
        }
        // Preserve the initial proof even if this batch itself displaces it.
        for (const id of remote.cartEditReceipts ?? []) appliedEdits.add(id);
        for (const number of remote.purchaseReceipts ?? []) appliedOrders.add(number);
        const guest = pendingGuestCart(uid);
        let next = importingLocal && !remote.version ? { ...initial } : { ...remote };
        const old = batch.legacy.at(-1);
        if (old?.base) next = reconcileCustomerEdits(old.base, old.payload, next);
        else if (old && !remote.version) next = { ...next, ...old.payload };
        if (guest.length) next.cart = mergeCartSnapshots(guest, next.cart);
        // When the cache already contains offline changes, replay from the
        // journal's original cart, not from the already-updated quantity.
        let firstCart = !remote.version;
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
          if (edit.clear) bindClear(uid, edit, next);
          if (firstCart && edit.base.cart) {
            if (!edit.guestTransfer) next.cart = edit.base.cart;
            firstCart = false;
          }
          if (edit.purchase) {
            if (!appliedOrders.has(edit.purchase.number)) next = applyPurchase(next, edit.purchase);
          } else if (appliedEdits.has(edit.id)) {
            // Only the cart was acknowledged. The edit can hold other lists.
            next = reconcileCustomerEdits(
              edit.base,
              { ...edit.payload, cart: edit.base.cart },
              next,
            );
          } else if (edit.guestTransfer) {
            // The guest's explicit checkout selection wins on the same SKU or
            // program. Matching lines are replaced once, never summed.
            // A retry must not replace a newer quantity from a second device.
            const receipts = next.cartEditReceipts ?? [];
            next.cart = mergeCartSnapshots(edit.payload.cart, next.cart);
            next.cartEditReceipts = [...receipts, edit.id].slice(-cartEditWindow);
          } else
            next = reconcileCustomerEdits(
              edit.base,
              edit.payload,
              next,
              edit.clear,
              edit.id,
              edit.legacyUnitDeltas === true,
            );
        }
        if (Array.isArray(next.cart)) next.cart = normalizeEventLines(next.cart);
        if (!validState({ ...next, version: remote.version }))
          throw new Error('Invalid customer state');
        const { state, deferred } = planStateWrite(remote, next);
        const changed =
          differs(remote, state) ||
          remote.purchaseReceipts !== state.purchaseReceipts ||
          remote.cartEditReceipts !== state.cartEditReceipts;
        if (changed) {
          try {
            const version = remote.version + 1;
            let saved;
            try {
              saved = await upsertCloudState(uid, state, signal);
            } catch (error) {
              if (
                error.status !== 503 ||
                !remote.version ||
                deferred.has('cart') ||
                (remote.cartEditReceipts === state.cartEditReceipts &&
                  remote.purchaseReceipts === state.purchaseReceipts)
              )
                throw error;
              // A full archive cannot authorize a debit. Save unrelated
              // preferences against the original revision and keep the cart.
              const independent = {
                ...state,
                cart: remote.cart,
                purchaseReceipts: remote.purchaseReceipts,
                cartEditReceipts: remote.cartEditReceipts,
              };
              if (!differs(remote, independent)) throw error;
              saved = await upsertCloudState(uid, independent, signal);
              deferred.add('cart');
            }
            if (saved?.replayed) {
              if (saved.version !== remote.version || ++conflicts > 3)
                throw new Error('Unconfirmed customer state version');
              for (const id of saved.replayed.cartEditReceipts) appliedEdits.add(id);
              for (const number of saved.replayed.purchaseReceipts) appliedOrders.add(number);
              continue;
            }
            if (saved?.version !== version) throw new Error('Unconfirmed customer state version');
          } catch (error) {
            if (error.status === 409 && ++conflicts <= 3 && !signal.aborted) continue;
            throw error;
          }
        }
        if (signal.aborted) return;
        conflicts = 0;
        importingLocal = false;
        if (deferred.size) {
          const accepted = batch.edits.filter(
            (edit) => !Object.keys(edit.payload).some((field) => deferred.has(field)),
          );
          acknowledgeCustomerEdits(uid, { edits: accepted, legacy: [] });
          if (!remote.version && accepted.length === batch.edits.length && !batch.legacy.length)
            rememberCustomerEdit(uid, state, next);
          if (changed) committed();
          if (refreshQueued) continue;
          status('error');
          return;
        }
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
    clearPersonalization() {
      rememberClear(uid);
      view = { ...view, wishlist: [], recentlyViewed: [] };
    },
    stage(next, purchaseApplied = false) {
      if (signal.aborted) return false;
      const changed = rememberCustomerEdit(
        uid,
        purchaseApplied ? { ...view, cart: next.cart } : view,
        next,
      );
      if (!changed && !purchaseApplied) return false;
      view = next;
      status(navigator.onLine ? 'syncing' : 'offline');
      return true;
    },
    checkpoint() {
      if (!signal.aborted) persistVolatileEdits(uid);
    },
    sync() {
      if (signal.aborted) return Promise.resolve();
      if (!navigator.onLine) {
        persistVolatileEdits(uid);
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
