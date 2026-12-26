import { products } from './products.js';

export function matchesCollection(product, category, subcategory) {
  const sharedSocks =
    product.subcategory === 'socks' && ['clothing', 'accessories'].includes(category);
  return (
    (!category || product.category === category || sharedSocks) &&
    (!subcategory || product.subcategory === subcategory)
  );
}
export const isUpcoming = (product) => product.available === false || product.comingSoon === true;

export function collectionState(category, subcategory, catalogue = products) {
  const entries = catalogue.filter((product) => matchesCollection(product, category, subcategory));
  if (!entries.length) return 'empty';
  return entries.every(isUpcoming) ? 'preview' : 'open';
}
