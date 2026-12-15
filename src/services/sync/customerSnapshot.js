import { MAX_COMPARE, MAX_RECENT } from './protocol';
import { isOrderNumber } from '../../utils/eventRegistration';
import { positiveQuantity } from '../../utils/cartLines';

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

export function reconcileCustomerEdits(base, edited, remote, clear = false) {
  const result = { ...remote };
  for (const field of customerLists) {
    if (sameCustomerList(field, base?.[field], edited?.[field])) continue;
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
      const change = local.get(key);
      if (equal(old, valueOf(change, field)) || !equal(old, valueOf(latest.get(key), field)))
        continue;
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
