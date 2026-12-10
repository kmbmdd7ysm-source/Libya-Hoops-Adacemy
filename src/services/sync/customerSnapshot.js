const collections = ['cart', 'wishlist', 'compare', 'recentlyViewed'];
const itemKey = (value, field) => typeof value === 'string' ? value : field === 'cart' ? value?.key : value?.id;
const stable = value => value && typeof value === 'object'
  ? Array.isArray(value) ? value.map(stable) : Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
  : value;
const equal = (a,b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export function reconcileCustomerEdits(base, edited, remote) {
  const result = { ...remote };
  for (const field of collections) {
    const index = list => new Map((list || []).map(item => [itemKey(item, field), item]).filter(([key]) => key));
    const before = index(base?.[field]);
    const local = index(edited?.[field]);
    const latest = index(remote?.[field]);
    for (const key of new Set([...before.keys(), ...local.keys()])) {
      const old = before.get(key);
      const change = local.get(key);
      if (equal(old,change) || !equal(old,latest.get(key))) continue;
      if (change === undefined) latest.delete(key);
      else latest.set(key, change);
    }
    // Keep the local ordering for recently viewed products and other ordered lists.
    const order = [...new Set([...local.keys(), ...latest.keys()])].filter(key => latest.has(key));
    result[field] = order.map(key => latest.get(key));
  }
  return result;
}
