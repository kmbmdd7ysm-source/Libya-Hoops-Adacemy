import ProductCard from '../shop/ProductCard';
import { products } from '../../data/products';
import { recommend } from '../../utils/recommendations';
import { isUpcoming } from '../../data/collectionState';
import { rotateProducts } from '../../utils/productRotation';
import { useRecentlyViewed } from '../../hooks/useRecentlyViewed';
import { useWishlist } from '../../hooks/useWishlist';
import { useCart } from '../../context/CartContext';
import { useLanguage } from '../../context/LanguageContext';

export default function Recommendations({ current, related = [], excludedIds = [] }) {
  const { ids } = useRecentlyViewed(),
    w = useWishlist(),
    { items } = useCart(),
    { t } = useLanguage();
  const excluded = new Set([...excludedIds, ...related.map((item) => item.id)]);
  const list = recommend(products, {
    current,
    recent: ids,
    wishlist: w.ids || [],
    cart: items,
  })
    .filter((item) => !excluded.has(item.id) && !isUpcoming(item))
    .slice(0, 8);
  const picks = rotateProducts(
    [...related.filter((item) => !isUpcoming(item)), ...list],
    current?.id ?? 'related',
  ).slice(0, 4);
  return <ProductShelf title={t.product.related} items={picks} />;
}

export function ProductShelf({ title, items, recent = false }) {
  if (!items.length) return null;
  const showNew = items.some((item) => !item.newArrival);
  return (
    <section className="section product-shelf">
      <div className="container">
        <h2 className="section-title">{title}</h2>
        <div className="product-grid">
          {items.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              showNew={showNew}
              savedList={recent ? 'recent' : undefined}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
