import { canonicalVariantSku } from '../../utils/variantSku.js';
import { products } from '../../data/products';
import CartVariant from '../cart/CartVariant';

export default function OrderItemVariant({ item }) {
  if (typeof item.variant === 'string')
    return (
      <small>
        <bdi>{item.variant}</bdi>
      </small>
    );
  if (item.variant) return <CartVariant item={{ ...item.variant, id: item.id, type: 'product' }} />;
  if (!item.sku) return null;
  for (const product of products) {
    const variant = product.variants.find((choice) => choice.sku === canonicalVariantSku(item.sku));
    if (variant) return <CartVariant item={{ ...variant, id: product.id, type: 'product' }} />;
  }
  return null;
}
