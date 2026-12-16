export function eventPublicId(id) {
  if (typeof id !== 'string') return null;
  if (/^ev\d{2,6}$/i.test(id)) return 'LHA-EVENT-' + id.toUpperCase();
  return /^(?:LHA-EV-\d{6,8}|LHA-EVENT-EV\d{2,6})$/.test(id) ? id : null;
}

export const isEventRegistrationId = (value) =>
  typeof value === 'string' && /^LHA-EVR-\d{7,}$/.test(value);
export const isOrderNumber = (value) => typeof value === 'string' && /^LH-ORD-\d{7,}$/.test(value);
export function validEventPrice(value) {
  // Match Center Vision Decimal(20,4) and the cart's safe minor-unit range.
  return (
    (typeof value === 'number' || typeof value === 'string') &&
    /^\d{1,16}(?:\.\d{1,4})?$/.test(String(value)) &&
    Number.isSafeInteger(Math.round(Number(value) * 100))
  );
}

// Only an explicit free review can be pending without an order. Missing
// amounts, empty strings and values rounded to zero are not a free receipt.
export function isFreeEventReview({ reviewPending, status, orderPublicId, price, currencyCode }) {
  return (
    reviewPending === true &&
    status === 'PENDING' &&
    orderPublicId === null &&
    (price === null || (validEventPrice(price) && Number(price) === 0)) &&
    (currencyCode == null || (typeof currencyCode === 'string' && /^[A-Z]{3}$/.test(currencyCode)))
  );
}

// A central registration represents one place, even in older carts with different line keys.
export function normalizeEventLines(items) {
  if (!items.some((item) => item?.type === 'event')) return items;
  const positions = new Map();
  const result = [];
  for (const item of items) {
    if (item?.type !== 'event') {
      result.push(item);
      continue;
    }
    const line = item.quantity === 1 ? item : { ...item, quantity: 1 };
    const id = item.registrationId;
    if (isEventRegistrationId(id) && positions.has(id)) {
      result[positions.get(id)] = line;
    } else {
      if (isEventRegistrationId(id)) positions.set(id, result.length);
      result.push(line);
    }
  }
  return result;
}
