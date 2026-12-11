import { MAX_COMPARE, MAX_RECENT } from './protocol';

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

export function reconcileCustomerEdits(base, edited, remote) {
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
