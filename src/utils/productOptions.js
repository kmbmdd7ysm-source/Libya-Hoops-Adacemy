import { isUpcoming } from './catalog';
import { stockOf } from '../hooks/useCatalogInventory';

export function getPurchasableVariants(product, inventory) {
  if (!product || isUpcoming(product) || (!inventory && product.availability === 'sold-out'))
    return [];
  return (product?.variants || []).filter((variant) => stockOf(variant, inventory) > 0);
}

export function getCompareAction(product, inventory) {
  const available = getPurchasableVariants(product, inventory);
  if (!available.length) return { type: 'unavailable', variant: null };

  // A purchasable variant can only come from the product's variants array.
  // Count the full catalog, not just the variants that are currently in stock.
  const sizes = new Set(product.variants.map((variant) => variant.size).filter(Boolean));
  const colors = new Set(product.variants.map((variant) => variant.color).filter(Boolean));
  const requiresChoice = sizes.size > 1 || colors.size > 1;

  return requiresChoice
    ? { type: 'choose-options', variant: null }
    : { type: 'add', variant: available[0] };
}
