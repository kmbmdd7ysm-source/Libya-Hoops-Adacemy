export const MAX_CART_QUANTITY = 99;
const allowedTypes = new Set(['product', 'training', 'event']);
const localImage = (value) => typeof value === 'string' && value.startsWith('/') &&
  !value.startsWith('//') && !/[\\\r\n\t]/.test(value) ? value : undefined;
const validString = (value) => typeof value === 'string' && value.length > 0;

export function cartQuantity(value, maxStock, fallback = 1) {
  if (!Number.isSafeInteger(value)) return fallback;
  const limit = Number.isSafeInteger(maxStock)
    ? Math.max(1, Math.min(MAX_CART_QUANTITY, maxStock))
    : MAX_CART_QUANTITY;
  return Math.max(1, Math.min(value, limit));
}

export function normalizeCartLine(line) {
  if (
    !line || typeof line !== 'object' || !allowedTypes.has(line.type) ||
    !validString(line.key) || (!validString(line.id) && !validString(line.slug)) ||
    typeof line.price !== 'number' || !Number.isFinite(line.price) || line.price < 0 || !Number.isSafeInteger(Math.round(line.price * 100)) ||
    (typeof line.name !== 'string' && (!line.name || !validString(line.name.en) || !validString(line.name.ar)))
  ) return null;

  return {
    ...line,
    id: validString(line.id) ? line.id : line.slug,
    image: localImage(line.image),
    size: typeof line.size === 'string' ? line.size : undefined,
    color: typeof line.color === 'string' ? line.color : undefined,
    maxStock: Number.isSafeInteger(line.maxStock) ? cartQuantity(line.maxStock) : undefined,
    quantity: line.type === 'product' ? cartQuantity(line.quantity, line.maxStock) : 1,
  };
}

export function normalizeCartItems(items) {
  if (!Array.isArray(items)) return [];
  const keys = new Set();
  const plans = new Set();
  return items.flatMap((entry) => {
    const line = normalizeCartLine(entry);
    if (!line || keys.has(line.key) || (line.type === 'training' && plans.has(line.id))) return [];
    keys.add(line.key);
    if (line.type === 'training') plans.add(line.id);
    return [line];
  });
}
