import { getProduct } from '../data/products.js';
import { getTraining } from '../data/onlineTraining.js';
import { getEvent } from '../data/events.js';
import { trainingDetailPath } from '../data/trainingDiscovery.js';

// The shopping bag can be hydrated from browser storage or a persisted profile.
// Its legacy href is display data, not a trusted navigation destination.
export function cartItemDestination(item) {
  if (!item || typeof item.slug !== 'string') return null;
  if (item.type === 'product') {
    const product = getProduct(item.slug);
    return product ? `/products/${product.slug}` : null;
  }
  if (item.type === 'training') {
    const program = getTraining(item.slug);
    return program ? trainingDetailPath(program, item.purchaseOption) : null;
  }
  if (item.type === 'event') {
    const event = getEvent(item.slug);
    return event ? `/events/${event.slug}` : null;
  }
  return null;
}
