import { MAX_COMPARE, MAX_RECENT } from './protocol';
import { isOrderNumber } from '../../utils/eventRegistration';
import { cartSku, positiveQuantity, quantityLimit } from '../../utils/cartLines';

export const cartEditWindow = 128;
export const customerLists = ['cart', 'wishlist', 'compare', 'recentlyViewed'];
const itemKey = (item, field) =>
  typeof item === 'string'
    ? item
    : field === 'cart'
      ? item?.type === 'training'
        ? 'training:' + item.id
        : item?.key
      : item?.id;
const stable = (value) =>
  value && typeof value === 'object'
    ? Array.isArray(value)
      ? value.map(stable)
      : Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, stable(value[key])]),
        )
    : value;
const equal = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
const valueOf = (item, field) => {
  if (field === 'wishlist' || field === 'compare') return itemKey(item, field);
  return field === 'recentlyViewed' && typeof item === 'string' ? { id: item } : item;
};
const list = (value) => (Array.isArray(value) ? value : []);

export function sameCustomerList(field, left, right) {
  const a = list(left),
    b = list(right);
  return a.length === b.length && a.every((v, i) => equal(valueOf(v, field), valueOf(b[i], field)));
}

export function deductPurchase(lines, cart, matchGeneration = true) {
  const identity = (line) =>
    matchGeneration ? JSON.stringify([line.key, line.cartGeneration]) : line.key;
  const purchased = new Map();
  for (const line of lines) {
    if (positiveQuantity(line?.quantity)) {
      const key = identity(line);
      purchased.set(key, (purchased.get(key) || 0) + line.quantity);
    }
  }
  return cart.flatMap((line) => {
    const key = identity(line);
    if (!purchased.has(key)) return [line];
    const quantity = Math.max(0, line.quantity - purchased.get(key));
    purchased.set(key, Math.max(0, purchased.get(key) - line.quantity));
    return quantity ? [{ ...line, quantity }] : [];
  });
}

export function applyPurchase(state, purchase) {
  if (
    !isOrderNumber(purchase.number) ||
    !Array.isArray(purchase.lines) ||
    !purchase.lines.length ||
    !purchase.lines.every(
      (line) => typeof line?.key === 'string' && positiveQuantity(line.quantity),
    )
  )
    throw new Error('Invalid customer purchase');
  const receipts = state.purchaseReceipts ?? [];
  if (receipts.includes(purchase.number)) return state;
  return {
    ...state,
    cart: deductPurchase(purchase.lines, state.cart),
    purchaseReceipts: [...receipts, purchase.number].slice(-128),
  };
}

// Only a durable operation ID permits additive rebasing. Without it a lost
// response could add the same quantity again. Old snapshots remain conditional
// replacements. A checkout receipt has its own independent deduplication key.
// New insertions always have a generation. For pre-generation products we
// accept only a quantity change to the same still-present, identifiable SKU.
// A missing line (including a checkout debit) or replacement wins on conflict.
function legacyUnits(initial, edited, remote) {
  if (!initial || !remote || !cartSku(initial)) return false;
  return [remote, edited].every(
    (line) =>
      !line ||
      (line.type === 'product' &&
        line.id === initial.id &&
        !line.cartGeneration &&
        cartSku(line) === cartSku(initial)),
  );
}

function rebaseUnits(initial, edited, remote, legacyUnitDeltas) {
  const anchor = initial ?? edited;
  if (
    anchor.type !== 'product' ||
    (!anchor.cartGeneration && !(legacyUnitDeltas && legacyUnits(initial, edited, remote))) ||
    (initial && edited && initial.cartGeneration !== edited.cartGeneration) ||
    (remote &&
      (remote.type !== 'product' ||
        remote.id !== anchor.id ||
        (initial && initial.cartGeneration !== remote.cartGeneration)))
  )
    return remote;
  const delta = (edited?.quantity ?? 0) - (initial?.quantity ?? 0);
  if (!remote) return delta > 0 ? { ...edited, quantity: delta } : undefined;
  // Concurrent first insertions of the same product have different generations.
  // An identical generation is a cache replay, not a second insertion.
  if (!initial && remote.cartGeneration === edited.cartGeneration) return remote;
  const limit = Math.max(remote.quantity, quantityLimit(remote));
  const quantity = Math.min(limit, remote.quantity + delta);
  return quantity > 0 ? { ...remote, quantity } : undefined;
}

export function reconcileCustomerEdits(
  base,
  edited,
  remote,
  clear = false,
  cartEditId = undefined,
  legacyUnitDeltas = false,
) {
  const result = { ...remote };
  for (const field of customerLists) {
    if (sameCustomerList(field, base?.[field], edited?.[field])) continue;
    const rebase =
      field === 'cart' &&
      cartEditId &&
      [...base.cart, ...edited.cart].some(
        (line) =>
          line.type === 'product' && (line.cartGeneration || (legacyUnitDeltas && cartSku(line))),
      );
    if (rebase) {
      const receipts = remote.cartEditReceipts ?? [];
      if (receipts.includes(cartEditId)) continue;
      result.cartEditReceipts = [...receipts, cartEditId].slice(-cartEditWindow);
    }
    const index = (values) => {
      const indexed = new Map();
      for (const item of list(values)) {
        const key = itemKey(item, field);
        if (key) indexed.set(key, item);
      }
      return indexed;
    };
    const before = index(base?.[field]),
      local = index(edited?.[field]),
      latest = index(remote?.[field]);
    for (const key of new Set([...before.keys(), ...local.keys()])) {
      // Re-adding a cleared favorite creates a new timestamp under the same ID.
      if (clear && !equal(before.get(key), latest.get(key))) continue;
      const old = valueOf(before.get(key), field);
      let change = local.get(key);
      if (equal(old, valueOf(change, field))) continue;
      if (!equal(old, valueOf(latest.get(key), field))) {
        if (!rebase) continue;
        change = rebaseUnits(old, change, latest.get(key), legacyUnitDeltas);
      }
      if (change === undefined) latest.delete(key);
      else latest.set(key, change);
    }
    const order = [...new Set([...local.keys(), ...latest.keys()])].filter((key) =>
      latest.has(key),
    );
    const limit =
      field === 'compare' ? MAX_COMPARE : field === 'recentlyViewed' ? MAX_RECENT : order.length;
    result[field] = order.slice(0, limit).map((key) => latest.get(key));
  }
  return result;
}
